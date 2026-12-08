// 订单履约 SSE 连接核心：依赖注入 fetch/定时器，纯逻辑可测；uni/客户端绑定见 fulfillment-stream.ts。
import { consumeSseBuffer } from './sse';

export interface FulfillmentStepDto {
    key: string;
    label: string;
    done: boolean;
    active: boolean;
    at?: string | null;
}

export interface FulfillmentEtaDto {
    minutes: number;
    at?: string | null;
    overdueMinutes: number;
    /** rider / promised / delivered / none */
    source: string;
}

export interface FulfillmentRiderDto {
    realName: string;
    phone?: string | null;
    credit: number;
    deliveryStatus?: string | null;
    distanceMeters?: number | null;
    etaMinutes?: number | null;
    relayStage?: string | null;
    location?: { lat: number; lng: number } | null;
    destination?: { name: string; detail?: string | null; lat: number; lng: number } | null;
}

export interface FulfillmentSnapshotDto {
    statusKey: string;
    statusText: string;
    promisedAt?: string | null;
    deliveredAt?: string | null;
    updatedAt?: string | null;
    eta: FulfillmentEtaDto;
    flags: { canTrack: boolean; canUrge: boolean; isDelayed: boolean; isTerminal: boolean };
    timeline: FulfillmentStepDto[];
    rider: FulfillmentRiderDto | null;
}

export interface FulfillmentStreamOptions {
    orderId: string;
    onSnapshot: (snapshot: FulfillmentSnapshotDto) => void;
    onDone?: () => void;
    onError?: (e: unknown) => void;
}

export interface FulfillmentStreamDeps {
    url: string;
    /** 每次（重）连都重新取头，保证 token 刷新后生效 */
    getHeaders: () => Record<string, string>;
    fetchImpl?: typeof fetch;
    setTimeoutImpl?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimeoutImpl?: (id: ReturnType<typeof setTimeout>) => void;
}

/**
 * 建立事件流并自动重连（指数退避 1/2/4/8/15s）。
 * 401/403 视为会话失效，不再重试；收到 done 主动停止。
 * @returns 关闭函数
 */
export function startFulfillmentStream(opts: FulfillmentStreamOptions, deps: FulfillmentStreamDeps): () => void {
    const doFetch = deps.fetchImpl ?? fetch;
    const setT = deps.setTimeoutImpl ?? setTimeout;
    const clearT = deps.clearTimeoutImpl ?? clearTimeout;

    let stopped = false;
    let retry = 0;
    let controller: AbortController | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
        if (stopped) return;
        controller = new AbortController();
        try {
            const res = await doFetch(deps.url, {
                method: 'GET',
                headers: { ...deps.getHeaders(), Accept: 'text/event-stream' },
                signal: controller.signal,
                cache: 'no-store',
            });
            // 会话失效重试无意义，直接交给页面登录态处理
            if (res.status === 401 || res.status === 403) {
                stopped = true;
                opts.onError?.(new Error(`SSE ${res.status}`));
                return;
            }
            if (!res.ok || !res.body) throw new Error(`SSE ${res.status}`);

            retry = 0;
            const reader = (res.body as any).getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';
            while (!stopped) {
                const { done, value } = await reader.read();
                if (done) break;
                const parsed = consumeSseBuffer(buffer, decoder.decode(value, { stream: true }));
                buffer = parsed.rest;
                for (const evt of parsed.events) {
                    if (!evt.data) continue;
                    if (evt.event === 'snapshot') {
                        try {
                            opts.onSnapshot(JSON.parse(evt.data) as FulfillmentSnapshotDto);
                        } catch (_e) {
                            // 忽略单帧解析失败，等待下一帧
                        }
                    } else if (evt.event === 'done') {
                        stopped = true;
                        opts.onDone?.();
                        return;
                    }
                }
            }
            if (!stopped) throw new Error('SSE closed');
        } catch (e) {
            if (stopped) return;
            opts.onError?.(e);
            retry += 1;
            const delay = Math.min(15000, 1000 * 2 ** (retry - 1));
            retryTimer = setT(connect, delay);
        }
    };

    void connect();

    return () => {
        stopped = true;
        if (retryTimer) {
            clearT(retryTimer);
            retryTimer = null;
        }
        try {
            controller?.abort();
        } catch (_e) {
            // noop
        }
    };
}

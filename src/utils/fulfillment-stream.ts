// 订单履约 SSE 客户端（P0）
//
// H5：fetch + ReadableStream 解析 text/event-stream；断线按指数退避重连。
// 小程序/App：不支持流式读取，返回 null，由页面回退到 10s 轮询（fetchOrderFulfillment）。
import { getShopApiHeaders, getShopApiUrl } from '../api/client';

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

/** H5 才支持流式读取；其余端返回 false 由调用方降级轮询 */
export function canUseFulfillmentStream(): boolean {
    // #ifdef H5
    return typeof fetch !== 'undefined' && typeof ReadableStream !== 'undefined';
    // #endif
    // #ifndef H5
    return false;
    // #endif
}

function parseSseBlock(block: string): { event: string; data: string } {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    return { event, data: data.join('\n') };
}

/**
 * 打开订单履约事件流。
 * @returns 关闭函数；当前端不支持 SSE 时返回 null（调用方应回退轮询）。
 */
export function openFulfillmentStream(opts: FulfillmentStreamOptions): (() => void) | null {
    if (!canUseFulfillmentStream()) return null;
    const base = getShopApiUrl().replace(/\/shop-api\/?$/, '');
    const url = `${base}/fulfillment/stream?orderId=${encodeURIComponent(opts.orderId)}`;

    let stopped = false;
    let retry = 0;
    let controller: AbortController | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
        if (stopped) return;
        controller = new AbortController();
        try {
            const res = await fetch(url, {
                method: 'GET',
                headers: { ...getShopApiHeaders(), Accept: 'text/event-stream' },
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
            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';
            while (!stopped) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const blocks = buffer.split('\n\n');
                buffer = blocks.pop() ?? '';
                for (const block of blocks) {
                    const parsed = parseSseBlock(block);
                    if (!parsed.data) continue;
                    if (parsed.event === 'snapshot') {
                        try {
                            opts.onSnapshot(JSON.parse(parsed.data) as FulfillmentSnapshotDto);
                        } catch (_e) {
                            // 忽略单帧解析失败，等待下一帧
                        }
                    } else if (parsed.event === 'done') {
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
            retryTimer = setTimeout(connect, delay);
        }
    };

    void connect();

    return () => {
        stopped = true;
        if (retryTimer) {
            clearTimeout(retryTimer);
            retryTimer = null;
        }
        try {
            controller?.abort();
        } catch (_e) {
            // noop
        }
    };
}

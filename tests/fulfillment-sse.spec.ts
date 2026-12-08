import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeSseBuffer, parseSseBlock } from '../src/utils/sse';
import { startFulfillmentStream } from '../src/utils/fulfillment-stream-core';

function streamRes(chunks: string[], status = 200) {
    let i = 0;
    return {
        ok: status >= 200 && status < 300,
        status,
        body: {
            getReader: () => ({
                read: async () =>
                    i < chunks.length
                        ? { done: false, value: new TextEncoder().encode(chunks[i++]) }
                        : { done: true, value: undefined },
            }),
        },
    } as any;
}

/** 连续让出微任务，等待 connect/read 链推进 */
async function flush(times = 40) {
    for (let i = 0; i < times; i++) await Promise.resolve();
}

const makeOpts = () => ({
    orderId: '1',
    onSnapshot: vi.fn(),
    onDone: vi.fn(),
    onError: vi.fn(),
});

describe('SSE 文本解析', () => {
    it('解析 event/data，多行 data 用换行拼接', () => {
        expect(parseSseBlock('event: snapshot\ndata: {"a":1}')).toEqual({
            event: 'snapshot',
            data: '{"a":1}',
        });
        expect(parseSseBlock('data: line1\ndata: line2')).toEqual({
            event: 'message',
            data: 'line1\nline2',
        });
    });

    it('分帧：跨 chunk 的未闭合事件留到下一次拼接', () => {
        const first = consumeSseBuffer('', 'event: snapshot\ndata: {"a":');
        expect(first.events).toEqual([]);
        expect(first.rest).toBe('event: snapshot\ndata: {"a":');

        const second = consumeSseBuffer(first.rest, '1}\n\n: ping\n\nevent: done\ndata: {}\n\n');
        expect(second.events).toEqual([
            { event: 'snapshot', data: '{"a":1}' },
            { event: 'message', data: '' },
            { event: 'done', data: '{}' },
        ]);
        expect(second.rest).toBe('');
    });
});

describe('startFulfillmentStream', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('收到 snapshot 后回调；done 后停止且不再重连', async () => {
        const opts = makeOpts();
        const fetchImpl = vi.fn(async () =>
            streamRes([
                'event: snapshot\ndata: {"statusKey":"delivering","timeline":[]}\n\n',
                'event: done\ndata: {}\n\n',
            ]),
        );
        const close = startFulfillmentStream(opts, {
            url: '/fulfillment/stream?orderId=1',
            getHeaders: () => ({ Authorization: 'Bearer t' }),
            fetchImpl: fetchImpl as any,
        });

        await flush();
        expect(opts.onSnapshot).toHaveBeenCalledWith({ statusKey: 'delivering', timeline: [] });
        expect(opts.onDone).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(20_000);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        close();
    });

    it('同一 chunk 内多个事件按顺序处理，空 data 心跳被忽略', async () => {
        const opts = makeOpts();
        const fetchImpl = vi.fn(async () =>
            streamRes([
                'event: snapshot\ndata: {"statusKey":"assigned"}\n\n: ping\n\n',
                'event: snapshot\ndata: {"statusKey":"delivering"}\n\nevent: done\ndata: {}\n\n',
            ]),
        );
        const close = startFulfillmentStream(opts, {
            url: '/x',
            getHeaders: () => ({}),
            fetchImpl: fetchImpl as any,
        });
        await flush();
        expect(opts.onSnapshot.mock.calls.map(c => c[0].statusKey)).toEqual(['assigned', 'delivering']);
        expect(opts.onDone).toHaveBeenCalledTimes(1);
        expect(opts.onError).not.toHaveBeenCalled();
        close();
    });

    it('401/403 视为会话失效：只回调一次错误，不再重试', async () => {
        const opts = makeOpts();
        const fetchImpl = vi.fn(async () => ({ ok: false, status: 401, body: null } as any));
        startFulfillmentStream(opts, {
            url: '/x',
            getHeaders: () => ({}),
            fetchImpl: fetchImpl as any,
        });

        await flush();
        expect(opts.onError).toHaveBeenCalledTimes(1);
        expect(opts.onSnapshot).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(60_000);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('网络失败后按 1s 退避重连，恢复后继续接收快照', async () => {
        const opts = makeOpts();
        const fetchImpl = vi
            .fn()
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValueOnce(streamRes(['event: snapshot\ndata: {"statusKey":"rider_assigned"}\n\n']));

        const close = startFulfillmentStream(opts, {
            url: '/x',
            getHeaders: () => ({}),
            fetchImpl: fetchImpl as any,
        });

        await flush();
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(opts.onError).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1000);
        await flush();
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(opts.onSnapshot).toHaveBeenCalledWith({ statusKey: 'rider_assigned' });
        close();
    });

    it('重连退避序列 1/2/4/8/15/15s', async () => {
        const opts = makeOpts();
        const delays: number[] = [];
        const fetchImpl = vi.fn(async () => {
            throw new Error('down');
        });
        startFulfillmentStream(opts, {
            url: '/x',
            getHeaders: () => ({}),
            fetchImpl: fetchImpl as any,
            setTimeoutImpl: ((fn: () => void, ms: number) => {
                delays.push(ms);
                return setTimeout(fn, ms);
            }) as any,
        });

        await flush();
        for (const wait of [1000, 2000, 4000, 8000, 15000, 15000]) {
            await vi.advanceTimersByTimeAsync(wait);
            await flush();
        }
        expect(delays).toEqual([1000, 2000, 4000, 8000, 15000, 15000, 15000]);
    });

    it('手动关闭后不再重连', async () => {
        const opts = makeOpts();
        const fetchImpl = vi.fn(async () => streamRes([]));
        const close = startFulfillmentStream(opts, {
            url: '/x',
            getHeaders: () => ({}),
            fetchImpl: fetchImpl as any,
        });

        await flush();
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        close();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('每次（重）连都重新取请求头，保证 token 刷新后生效', async () => {
        const opts = makeOpts();
        let n = 0;
        const getHeaders = vi.fn(() => ({ Authorization: `Bearer t${++n}` }));
        const fetchImpl = vi
            .fn()
            .mockRejectedValueOnce(new Error('down'))
            .mockResolvedValueOnce(streamRes(['event: done\ndata: {}\n\n']));

        const close = startFulfillmentStream(opts, {
            url: '/x',
            getHeaders,
            fetchImpl: fetchImpl as any,
        });

        await flush();
        await vi.advanceTimersByTimeAsync(1000);
        await flush();

        expect(getHeaders).toHaveBeenCalledTimes(2);
        expect((fetchImpl.mock.calls[1][1] as any).headers.Authorization).toBe('Bearer t2');
        close();
    });
});

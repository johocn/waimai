// 订单履约 SSE 客户端（P0，uni 绑定层）
//
// H5：fetch + ReadableStream 解析 text/event-stream；断线按指数退避重连。
// 小程序/App：不支持流式读取，返回 null，由页面回退到 10s 轮询（fetchOrderFulfillment）。
// 可测的连接/解析逻辑在 fulfillment-stream-core.ts 与 sse.ts。
import { getShopApiHeaders, getShopApiUrl } from '../api/client';
import { startFulfillmentStream } from './fulfillment-stream-core';
import type { FulfillmentStreamOptions } from './fulfillment-stream-core';

export type {
    FulfillmentStepDto,
    FulfillmentEtaDto,
    FulfillmentRiderDto,
    FulfillmentSnapshotDto,
    FulfillmentStreamOptions,
} from './fulfillment-stream-core';

/** H5 才支持流式读取；其余端返回 false 由调用方降级轮询 */
export function canUseFulfillmentStream(): boolean {
    // #ifdef H5
    return typeof fetch !== 'undefined' && typeof ReadableStream !== 'undefined';
    // #endif
    // #ifndef H5
    return false;
    // #endif
}

/**
 * 打开订单履约事件流。
 * @returns 关闭函数；当前端不支持 SSE 时返回 null（调用方应回退轮询）。
 */
export function openFulfillmentStream(opts: FulfillmentStreamOptions): (() => void) | null {
    if (!canUseFulfillmentStream()) return null;
    const base = getShopApiUrl().replace(/\/shop-api\/?$/, '');
    return startFulfillmentStream(opts, {
        url: `${base}/fulfillment/stream?orderId=${encodeURIComponent(opts.orderId)}`,
        getHeaders: getShopApiHeaders,
    });
}

/**
 * 支付状态分类：结算页轮询与支付结果页的统一口径。
 * 只做纯映射，不做任何 IO，便于单测。
 */

/** 已支付（含后续履约）的订单状态 */
const PAID_STATES = ['PaymentSettled', 'Settled', 'Shipped', 'PartiallyDelivered', 'Delivered', 'Completed'];
/** 已拉起收银台、等待微信异步回调的状态 */
const PROCESSING_STATES = ['PaymentAuthorized'];

export type PayOutcome = 'success' | 'pending' | 'unpaid';

export function isPaidOrderState(state: string): boolean {
    return PAID_STATES.includes(String(state || ''));
}

export function isProcessingOrderState(state: string): boolean {
    return PROCESSING_STATES.includes(String(state || ''));
}

/**
 * 按订单真实状态归类：
 * - 全部已支付 → success
 * - 存在处理中（PaymentAuthorized）或部分已支付 → pending
 * - 其余（ArrangingPayment/Cancelled/未知/空） → unpaid
 */
export function classifyPayOutcome(states: string[]): PayOutcome {
    let allPaid = true;
    let anyPaid = false;
    let anyProcessing = false;
    for (const s of states) {
        if (isPaidOrderState(s)) anyPaid = true; else allPaid = false;
        if (isProcessingOrderState(s)) anyProcessing = true;
    }
    if (states.length > 0 && allPaid) return 'success';
    if (anyProcessing || anyPaid) return 'pending';
    return 'unpaid';
}

/**
 * 是否保留可重开收银台的微信 JSAPI 授权单：
 * 微信收银台取消后订单停在 PaymentAuthorized，最后一笔 Authorized payment 带 jsapi 预支付参数，
 * 可在 prepay 有效期内直接重开收银台续付（货到付款等其它方式不可重开）。
 */
export function hasReopenableJsapiPayment(order: any): boolean {
    const payments = Array.isArray(order?.payments) ? order.payments : [];
    const authorized = [...payments].reverse().find((p: any) => String(p?.state ?? '') === 'Authorized');
    if (!authorized) return false;
    const pub = authorized?.metadata?.public || authorized?.metadata || {};
    return String(pub?.payType ?? '') === 'jsapi';
}

/** 订单是否处于「可重开微信收银台续付」状态 */
export function isReopenablePayState(order: any): boolean {
    return String(order?.state ?? '') === 'PaymentAuthorized' && hasReopenableJsapiPayment(order);
}

/**
 * 是否货到付款已下单（PaymentAuthorized + 生效中的支付全是 COD）：
 * COD handler 授权即代表订单已提交（送达时收款），不依赖微信回调，不应显示「支付处理中/微信确认中」。
 */
export function isCodOrder(order: any): boolean {
    if (String(order?.state ?? '') !== 'PaymentAuthorized') return false;
    const payments = Array.isArray(order?.payments) ? order.payments : [];
    const live = payments.filter((p: any) => ['Authorized', 'Settled'].includes(String(p?.state ?? '')));
    return live.length > 0 && live.every((p: any) => /^(cash-on-delivery|cod)$/i.test(String(p?.method ?? '')));
}

/**
 * 按订单真实对象归类支付结果（结果页用）：
 * - 已结算/已履约，或货到付款已下单 → success
 * - 微信等在线支付 PaymentAuthorized 等待回调 → pending
 * - 其余 → unpaid
 */
export function classifyOrderPayOutcome(orders: any[]): PayOutcome {
    let allPaid = true;
    let anyPaid = false;
    let anyProcessing = false;
    for (const order of orders || []) {
        const state = String(order?.state ?? '');
        const cod = isCodOrder(order);
        if (isPaidOrderState(state) || cod) anyPaid = true; else allPaid = false;
        if (isProcessingOrderState(state) && !cod) anyProcessing = true;
    }
    if ((orders?.length ?? 0) > 0 && allPaid) return 'success';
    if (anyProcessing || anyPaid) return 'pending';
    return 'unpaid';
}

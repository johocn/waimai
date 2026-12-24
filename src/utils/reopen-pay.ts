import { getChannelClient } from '../api/client';
import { ORDER_FRAGMENT } from '../api/fragments';
import { handlePayment } from '../composables/usePayment';

/**
 * 支付取消后的「重开收银台」。
 *
 * 背景（生产问题）：微信 JSAPI 用户在收银台点取消后，Vendure 把订单停在
 * `PaymentAuthorized`（payment 已 Authorized），而默认订单状态图**没有**
 * `PaymentAuthorized → ArrangingPayment` 的回退边，`addPaymentToOrder` 也只接受
 * `ArrangingPayment`。于是用户再次提交时既不能重新支付、活跃订单又是空的，
 * 前端就会提示「购物车为空」。
 *
 * 处理：取消时保留那笔 Authorized payment（微信 prepay 2 小时内可重复调起），
 * 再次提交直接复用它的签名参数重开收银台，不再重复下单/加支付。
 */

const PENDING_KEY = 'pending_pay_v1';
/** 微信统一下单 prepay_id 有效期 2 小时，超时后只能重新下单 */
export const PENDING_TTL_MS = 2 * 60 * 60 * 1000;

export interface PendingPayOrder {
    id: string;
    code: string;
    at: number;
}

function readMap(): Record<string, PendingPayOrder> {
    try {
        const raw = uni.getStorageSync(PENDING_KEY);
        const map = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {};
        return map && typeof map === 'object' ? map : {};
    } catch {
        return {};
    }
}

function writeMap(map: Record<string, PendingPayOrder>): void {
    try {
        uni.setStorageSync(PENDING_KEY, JSON.stringify(map));
    } catch {
        // 存储失败不影响支付
    }
}

/** 记录「已下单但未支付成功」的订单（按渠道 token 各存一条），刷新/返回后仍可续付 */
export function rememberPendingPay(token: string, order: { id: string | number; code: string }): void {
    if (!order?.code) return;
    const map = readMap();
    map[String(token || '')] = { id: String(order.id), code: String(order.code), at: Date.now() };
    writeMap(map);
}

export function readPendingPay(token: string): PendingPayOrder | null {
    const item = readMap()[String(token || '')];
    if (!item?.code) return null;
    if (Date.now() - Number(item.at || 0) > PENDING_TTL_MS) {
        clearPendingPay(token);
        return null;
    }
    return item;
}

export function clearPendingPay(token: string): void {
    const map = readMap();
    if (!map[String(token || '')]) return;
    delete map[String(token || '')];
    writeMap(map);
}

export interface ReopenResult {
    status: 'success' | 'pending' | 'fail';
    code?: string;
    message?: string;
}

/**
 * 重开微信收银台：订单为 PaymentAuthorized 时复用最后一笔 Authorized JSAPI payment，
 * 成功调起后轮询两次确认是否已结算（微信回调有延迟）。
 */
export async function reopenAuthorizedPay(order: {
    id: string;
    code: string;
    channelToken?: string;
}): Promise<ReopenResult> {
    if (!order?.code) return { status: 'fail' };
    const client = getChannelClient(order.channelToken || '');
    const query = `${ORDER_FRAGMENT}
        query OrderByCode($code: String!) { orderByCode(code: $code) { ...OrderDetail } }`;
    try {
        const res: any = await client.request(query, { code: order.code });
        const cur = res?.orderByCode;
        if (!cur) return { status: 'fail', message: '' };
        if (cur.state === 'PaymentSettled') return { status: 'success', code: cur.code };
        if (cur.state !== 'PaymentAuthorized') return { status: 'fail', message: '', code: cur.code };
        const payments: any[] = (cur.payments ?? []).filter((p: any) => p.state === 'Authorized');
        const payment = payments[payments.length - 1];
        const pub = payment?.metadata?.public || payment?.metadata || {};
        // JSAPI 复用签名参数重开收银台；H5 跳转复用 payUrl 重新跳转；其它方式只能让用户重新下单
        const isJsapi = pub.payType === 'jsapi';
        const isH5 = (pub.payType === 'h5' || pub.payType === 'dev-h5') && !!(payment?.h5Url || pub.h5Url || pub.payUrl || payment?.payUrl);
        if (!payment?.id || (!isJsapi && !isH5)) return { status: 'fail', message: '', code: cur.code };
        const r = await handlePayment('wechatpay', {
            ...payment,
            orderCode: cur.code,
            orderState: cur.state,
        });
        if (!r.success) return { status: 'fail', message: r.message, code: cur.code };
        if (!isJsapi) return { status: 'pending', code: cur.code };
        for (let i = 0; i < 2; i++) {
            await new Promise(resolve => setTimeout(resolve, 1500));
            try {
                const again: any = await client.request(query, { code: cur.code });
                if (again?.orderByCode?.state === 'PaymentSettled') return { status: 'success', code: cur.code };
            } catch {
                // 轮询失败按 pending 处理，由结果页继续查
            }
        }
        return { status: 'pending', code: cur.code };
    } catch (e: any) {
        return { status: 'fail', message: e?.response?.errors?.[0]?.message || e?.message };
    }
}

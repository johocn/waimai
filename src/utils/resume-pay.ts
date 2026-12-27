import { getChannelClient } from '../api/client';
import { ORDER_FRAGMENT } from '../api/fragments';
import { setActiveOrder } from '../api/mutations/checkout';
import { handlePayment, isWechatpayMethod, filterWechatMethodsForRuntime, type PaymentMethod } from '../composables/usePayment';
import { isCodPaymentCode } from './payment-method';
import { reopenAuthorizedPay } from './reopen-pay';

/** 待付款订单续付结果：blocked=当前购物车有未结算商品，已拦截 */
export type ResumePayStatus = 'success' | 'pending' | 'fail' | 'blocked';

export interface ResumePayOrder {
    id: string;
    code: string;
    /** 订单所属渠道 token（订单列表按渠道聚合而来；缺省退回站点渠道） */
    channelToken?: string;
    totalWithTax?: number;
    /** 用户指定的支付方式 code（如结算页改选货到付款）；缺省按微信优先自动选 */
    method?: string;
}

export interface ResumePayResult {
    status: ResumePayStatus;
    code?: string;
    /** 失败原因（优先后端返回的 message） */
    message?: string;
    /** blocked：当前购物车商品件数 */
    cartCount?: number;
    cartCode?: string;
}

/** 可提交支付的订单状态（Created/AddingItems 为未进入结算的购物车，同样允许） */
const PAYABLE_STATES = new Set(['Created', 'AddingItems', 'ArrangingPayment']);
/** 微信收银台取消后订单停留的状态：不能 addPaymentToOrder，只能复用已 Authorized 的预支付参数重开收银台 */
const REOPEN_STATE = 'PaymentAuthorized';

interface PayMethodInfo {
    id: string;
    code: string;
    name: string;
    isEligible: boolean;
    eligibilityMessage?: string | null;
}

/**
 * 待付款订单续付：切换活跃订单 → 选支付方式 → 提交支付 →（JSAPI）拉起收银台 → 轮询结算。
 *
 * 关键约束：Vendure 同一 session 每个渠道只有一个 activeOrder，
 * 若当前活跃购物车还有商品，直接 setActiveOrder 会让用户已选商品「消失」——
 * 此时返回 blocked，由页面提示先结算或清空购物车。
 */
export async function resumePay(order: ResumePayOrder): Promise<ResumePayResult> {
    const code = order?.code;
    if (!order?.id || !code) return { status: 'fail' };
    // 订单可能来自店铺渠道：所有调用固定在该渠道（与列表 myOrders 查询同源）
    const client = getChannelClient(order.channelToken || '');

    try {
        // 1. 活跃订单冲突检查：活跃购物车非空且不是本单 → 拦截
        const activeRes: any = await client.request(`${ORDER_FRAGMENT}
            query ActiveOrder { activeOrder { ...OrderDetail } }`);
        const active = activeRes?.activeOrder;
        if (active && String(active.id) !== String(order.id) && (active.lines?.length ?? 0) > 0) {
            return { status: 'blocked', cartCount: active.totalQuantity ?? active.lines.length, cartCode: active.code };
        }

        // 1.5 微信收银台取消后订单停在 PaymentAuthorized：直接复用 Authorized 预支付参数重开收银台
        //     （resumePaymentOrder 只接受 ArrangingPayment，addPaymentToOrder 在该状态下必失败）
        const curRes: any = await client.request(`${ORDER_FRAGMENT}
            query OrderByCode($code: String!) { orderByCode(code: $code) { ...OrderDetail } }`, { code });
        if (String(curRes?.orderByCode?.state ?? '') === REOPEN_STATE) {
            const reopened = await reopenAuthorizedPay({ id: order.id, code, channelToken: order.channelToken });
            return reopened.status === 'fail'
                ? { status: 'fail', message: reopened.message || '', code }
                : { status: reopened.status, code: reopened.code || code };
        }

        // 2. 切换活跃订单，拿到本单最新状态与支付参数
        const setRes: any = await setActiveOrder(order.id, client);
        const target = setRes?.campusResumePaymentOrder;
        if (!target?.id) return { status: 'fail', code };
        if (target?.state === 'PaymentSettled') return { status: 'success', code };
        if (!PAYABLE_STATES.has(String(target?.state ?? ''))) {
            return { status: 'fail', message: '', code };
        }

        // 3. 选支付方式：租户支付档案优先（未配置用全局微信兜底），微信按端兜底链取首个可用
        const [pmRes, channelPayRes]: any = await Promise.all([
            client.request('query { eligiblePaymentMethods { id name code isEligible eligibilityMessage } }'),
            client.request('query { resolvePaymentMethodsForChannel { id code name } }').catch(() => null),
        ]);
        const methods: PayMethodInfo[] = pmRes?.eligiblePaymentMethods ?? [];
        let eligible = methods.filter((m) => m.isEligible);
        if (channelPayRes) {
            const allowedPayCodes = new Set(
                (channelPayRes.resolvePaymentMethodsForChannel || []).map((m: any) => m.code),
            );
            eligible = eligible.filter((m) => allowedPayCodes.has(m.code));
        }
        eligible = filterWechatMethodsForRuntime(eligible);
        const preferred = String(order.method || '');
        const method = (preferred ? eligible.find((m) => m.code === preferred) : undefined)
            || eligible.find((m) => isWechatpayMethod(m.code))
            || eligible.find((m) => isCodPaymentCode(m.code))
            || eligible.find((m) => m.code === 'balance-pay')
            || eligible[0];
        if (!method) return { status: 'fail', message: '', code };
        // 平台适配层只认 wechatpay / cod 等基础 code（渠道专属 PM 如 wechatpay-jsapi、cashier-* 需归一）
        const handlerMethod = (isWechatpayMethod(method.code)
            ? 'wechatpay'
            : isCodPaymentCode(method.code) ? 'cod' : method.code) as PaymentMethod;

        // 4. 提交支付（wechatpay JSAPI 需 openid：公众号网页授权登录已写入客户档案）
        const metadata: Record<string, any> = {};
        if (isWechatpayMethod(method.code)) {
            let openid = uni.getStorageSync('auth_openid');
            if (!openid) {
                try {
                    const cust: any = await client.request('query ActiveCustomer { activeCustomer { id customFields { wechatOpenid wechatMiniOpenid } } }');
                    const cf = cust?.activeCustomer?.customFields || {};
                    openid = cf.wechatOpenid || cf.wechatMiniOpenid || '';
                } catch { /* 取不到交由后端报错 */ }
            }
            if (openid) metadata.openid = openid;
        }
        const payRes: any = await client.request(`${ORDER_FRAGMENT}
            mutation Pay($input: PaymentInput!) { addPaymentToOrder(input: $input) { ... on Order { ...OrderDetail } ... on ErrorResult { errorCode message } } }`, { input: { method: method.code, metadata } });
        const paid = payRes?.addPaymentToOrder;
        if (paid?.errorCode) return { status: 'fail', message: paid.message, code };

        const payments: any[] = paid?.payments ?? [];
        const lastPayment = payments[payments.length - 1];
        const pub = lastPayment?.metadata?.public || lastPayment?.metadata || {};

        // 余额支付即时结算：必须真正 PaymentSettled 才算成功（无第三方回调）
        if (handlerMethod === 'balance-pay') {
            if (paid?.state === 'PaymentSettled') return { status: 'success', code: paid?.code ?? code };
            const declined = lastPayment?.state === 'Declined';
            return { status: 'fail', message: declined ? (lastPayment?.errorMessage || '') : '', code };
        }

        // 5. 微信支付（小程序 wx.requestPayment / 公众号 WeixinJSBridge / H5 跳转）：PaymentAuthorized ≠ 已支付，
        // 须拉起收银台，结算靠微信异步回调
        if (paid?.state === 'PaymentAuthorized' && isWechatpayMethod(method.code)) {
            const result = await handlePayment(handlerMethod, {
                ...lastPayment,
                orderCode: paid?.code ?? code,
                orderState: paid?.state,
            });
            if (!result.success) {
                // 用户取消/失败：取消该笔 payment，让订单回到可支付状态（失败不阻断）
                try { await client.request(`mutation CancelPay($id: ID!) { cancelPayment(id: $id) { ... on Payment { id state } ... on ErrorResult { errorCode message } } }`, { id: lastPayment?.id }); } catch (e) { console.warn('[resume-pay] cancelPayment failed', e); }
                return { status: 'fail', message: result.message, code };
            }
            // H5 跳转支付：已离开页面，交给结果页继续查
            if (pub.payType === 'h5' || pub.payType === 'dev-h5') {
                return { status: 'pending', code: paid?.code ?? code };
            }
            const settled = await pollOrderSettled(client, paid?.code ?? code);
            return { status: settled ? 'success' : 'pending', code: paid?.code ?? code };
        }
        if (paid?.state === 'PaymentSettled' || paid?.state === 'PaymentAuthorized') {
            return { status: 'success', code: paid?.code ?? code };
        }
        // 其他方式（货到付款等）：交给平台适配层，成功即视为已发起
        const r = await handlePayment(handlerMethod, {
            ...lastPayment,
            orderCode: paid?.code ?? code,
            orderState: paid?.state,
        });
        return r.success ? { status: 'success', code: paid?.code ?? code } : { status: 'fail', message: r.message, code };
    } catch (e: any) {
        return { status: 'fail', message: e?.response?.errors?.[0]?.message || e?.message, code };
    }
}

/** 轮询订单是否已结算（微信异步回调有延迟：2 次 × 1.5s） */
async function pollOrderSettled(client: any, code: string): Promise<boolean> {
    for (let i = 0; i < 2; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        try {
            const res: any = await client.request(`${ORDER_FRAGMENT}
                query OrderByCode($code: String!) { orderByCode(code: $code) { ...OrderDetail } }`, { code });
            if (res?.orderByCode?.state === 'PaymentSettled') return true;
        } catch (e) { console.warn('[resume-pay] poll order failed', e); }
    }
    return false;
}

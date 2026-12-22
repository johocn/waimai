import { describe, it, expect } from 'vitest';
import {
    classifyPayOutcome,
    classifyOrderPayOutcome,
    isCodOrder,
    isPaidOrderState,
    isProcessingOrderState,
    hasReopenableJsapiPayment,
    isReopenablePayState,
} from '../src/utils/pay-status';

/** 支付结果归类：结算页轮询超时 / 结果页刷新共用同一口径 */
describe('pay-status', () => {
    it('已结算 → success', () => {
        expect(classifyPayOutcome(['PaymentSettled'])).toBe('success');
    });
    it('已履约（Shipped/Delivered）仍视为已支付 → success', () => {
        expect(classifyPayOutcome(['Shipped'])).toBe('success');
        expect(classifyPayOutcome(['Delivered'])).toBe('success');
    });
    it('已授权等待回调 → pending（处理中）', () => {
        expect(classifyPayOutcome(['PaymentAuthorized'])).toBe('pending');
    });
    it('未支付状态 → unpaid（可重新支付）', () => {
        expect(classifyPayOutcome(['ArrangingPayment'])).toBe('unpaid');
        expect(classifyPayOutcome(['Cancelled'])).toBe('unpaid');
        expect(classifyPayOutcome([''])).toBe('unpaid');
    });
    it('多单全部已支付 → success；部分支付/处理中 → pending', () => {
        expect(classifyPayOutcome(['PaymentSettled', 'Delivered'])).toBe('success');
        expect(classifyPayOutcome(['PaymentSettled', 'ArrangingPayment'])).toBe('pending');
    });
    it('状态判断', () => {
        expect(isPaidOrderState('PaymentSettled')).toBe(true);
        expect(isPaidOrderState('ArrangingPayment')).toBe(false);
        expect(isProcessingOrderState('PaymentAuthorized')).toBe(true);
        expect(isProcessingOrderState('PaymentSettled')).toBe(false);
    });

    it('微信收银台取消后停在 PaymentAuthorized 的 jsapi 单可重开续付', () => {
        const order = {
            state: 'PaymentAuthorized',
            payments: [
                { state: 'Authorized', method: 'wechatpay-jsapi', metadata: { public: { payType: 'jsapi', prepayId: 'x' } } },
            ],
        };
        expect(hasReopenableJsapiPayment(order)).toBe(true);
        expect(isReopenablePayState(order)).toBe(true);
    });

    it('货到付款/已取消支付/未到授权态不可重开', () => {
        const cod = {
            state: 'PaymentAuthorized',
            payments: [{ state: 'Authorized', method: 'cash-on-delivery', metadata: {} }],
        };
        expect(hasReopenableJsapiPayment(cod)).toBe(false);
        expect(isReopenablePayState(cod)).toBe(false);

        const cancelled = {
            state: 'PaymentAuthorized',
            payments: [{ state: 'Cancelled', method: 'wechatpay-jsapi', metadata: { public: { payType: 'jsapi' } } }],
        };
        expect(hasReopenableJsapiPayment(cancelled)).toBe(false);

        const arranging = {
            state: 'ArrangingPayment',
            payments: [{ state: 'Authorized', metadata: { public: { payType: 'jsapi' } } }],
        };
        expect(isReopenablePayState(arranging)).toBe(false);
    });

    it('货到付款已下单（含旧微信支付已取消）→ success，不显示微信处理中', () => {
        const codOrder = {
            state: 'PaymentAuthorized',
            payments: [
                { state: 'Cancelled', method: 'wechatpay-jsapi', metadata: { public: { payType: 'jsapi' } } },
                { state: 'Authorized', method: 'cash-on-delivery', metadata: {} },
            ],
        };
        expect(isCodOrder(codOrder)).toBe(true);
        expect(classifyOrderPayOutcome([codOrder])).toBe('success');

        const jsapiOrder = {
            state: 'PaymentAuthorized',
            payments: [{ state: 'Authorized', method: 'wechatpay-jsapi', metadata: { public: { payType: 'jsapi' } } }],
        };
        expect(isCodOrder(jsapiOrder)).toBe(false);
        expect(classifyOrderPayOutcome([jsapiOrder])).toBe('pending');
    });
});

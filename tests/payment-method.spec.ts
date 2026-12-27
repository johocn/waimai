import { describe, expect, it } from 'vitest';
import { isCodPaymentCode, isWechatpayCode, orderPaymentMethods } from '../src/utils/payment-method';

describe('payment-method helpers', () => {
    it('识别 COD / 门店收银系 code', () => {
        expect(isCodPaymentCode('cod')).toBe(true);
        expect(isCodPaymentCode('cash-on-delivery')).toBe(true);
        expect(isCodPaymentCode('cod-payment-template')).toBe(true);
        expect(isCodPaymentCode('cashier-official-01')).toBe(true);
        expect(isCodPaymentCode('wechatpay-mp')).toBe(false);
        expect(isCodPaymentCode('balance-pay')).toBe(false);
    });

    it('识别微信支付系 code', () => {
        expect(isWechatpayCode('wechatpay')).toBe(true);
        expect(isWechatpayCode('wechatpay-mp')).toBe(true);
        expect(isWechatpayCode('wechatpay-jsapi')).toBe(true);
        expect(isWechatpayCode('wechatpay-h5')).toBe(true);
        expect(isWechatpayCode('cashier-official-01')).toBe(false);
    });

    it('排序：微信 → 货到付款/门店收银 → 余额 → 其他，并按 code 去重', () => {
        const input = [
            { code: 'aggregate-pay' },
            { code: 'balance-pay' },
            { code: 'cashier-official-01' },
            { code: 'cash-on-delivery' },
            { code: 'wechatpay-h5' },
            { code: 'wechatpay-mp' },
            { code: 'cash-on-delivery' },
        ];
        expect(orderPaymentMethods(input).map((m) => m.code)).toEqual([
            'wechatpay-h5',
            'wechatpay-mp',
            'cashier-official-01',
            'cash-on-delivery',
            'balance-pay',
            'aggregate-pay',
        ]);
    });

    it('空列表安全返回空数组', () => {
        expect(orderPaymentMethods([])).toEqual([]);
    });
});

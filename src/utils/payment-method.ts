/** 是否微信支付系 code（wechatpay / wechatpay-mp / wechatpay-jsapi / wechatpay-h5） */
export function isWechatpayCode(code: string): boolean {
    const c = String(code || '');
    return c === 'wechatpay' || c.startsWith('wechatpay-');
}

/** 是否货到付款/门店收银类支付方式（含租户自建 cashier-* / cod-* 实例） */
export function isCodPaymentCode(code: string): boolean {
    const c = String(code || '');
    return c === 'cod' || c === 'cash-on-delivery' || c === 'cod-payment-template' || c.startsWith('cashier');
}

/**
 * C 端支付方式排序与去重（规则见 docs/projects/vendure/12-payment-rules.md）：
 * 微信系 → 货到付款/门店收银系 → 余额支付 → 其他；同 code 仅保留首个。
 */
export function orderPaymentMethods<T extends { code: string }>(list: T[]): T[] {
    const wx: T[] = [];
    const cod: T[] = [];
    const balance: T[] = [];
    const rest: T[] = [];
    for (const item of list || []) {
        const code = String((item as any)?.code || '');
        if (isWechatpayCode(code)) wx.push(item);
        else if (isCodPaymentCode(code)) cod.push(item);
        else if (code === 'balance-pay') balance.push(item);
        else rest.push(item);
    }
    const seen = new Set<string>();
    return [...wx, ...cod, ...balance, ...rest].filter((item) => {
        const code = String((item as any)?.code || '');
        if (seen.has(code)) return false;
        seen.add(code);
        return true;
    });
}

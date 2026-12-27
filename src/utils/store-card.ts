/** 距离展示：<1000m 显示米，否则保留 1 位小数公里；空值返回空串 */
export function formatDistanceText(meters: number | null | undefined): string {
    const n = Number(meters);
    if (meters == null || !Number.isFinite(n) || n < 0) return '';
    if (n < 1000) return `${Math.round(n)}m`;
    return `${(n / 1000).toFixed(1)}km`;
}

/** 分转元展示（去掉多余的 .00 / 末尾 0）：200 -> 2，250 -> 2.5，199 -> 1.99 */
export function formatYuanFromFen(fen: number | null | undefined): string {
    const n = Number(fen);
    if (fen == null || !Number.isFinite(n)) return '';
    return (n / 100).toFixed(2).replace(/\.?0+$/, '');
}

/** 店铺卡片评分文案：有评分展示 4.8，无评价返回空串 */
export function formatRatingText(rating: number | null | undefined): string {
    const n = Number(rating);
    if (rating == null || !Number.isFinite(n) || n <= 0) return '';
    return n.toFixed(1);
}

/** 划线价解析：仅当大于 0 且高于当前售价时返回（分），否则 null */
export function resolveOriginalPrice(raw: any, price: any): number | null {
    const n = Number(raw);
    if (raw == null || !Number.isFinite(n) || n <= 0) return null;
    const cur = Number(price);
    if (Number.isFinite(cur) && cur > 0 && n <= cur) return null;
    return Math.round(n);
}

/** 折扣文案：售价/划线价 → 8.5折；无有效折扣返回空串 */
export function formatDiscountText(originalPrice: number | null, price: number): string {
    if (!originalPrice || !price || price >= originalPrice) return '';
    const d = (price / originalPrice) * 10;
    return `${d.toFixed(1).replace(/\.0$/, '')}折`;
}

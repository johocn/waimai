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

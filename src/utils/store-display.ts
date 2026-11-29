/** 店铺显示名：后端 waimaiStoreList 优先取渠道 shopName，缺省兜底 channel.code；默认渠道 code 为
 * '__default_channel__'（vendure 内建占位），显示兜底为「平台」。空白名一律视为缺失，不渲染空店名。 */
export function storeDisplayName(name: string | null | undefined): string {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    return !trimmed || trimmed === '__default_channel__' ? '平台' : trimmed;
}

/** 商品描述纯文本化：vendure description 含 <p>/<img> 等富文本标签，列表场景仅取纯文本 */
export function plainDescription(html: string | null | undefined): string {
    return (html ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * 配送路线语义（campus-delivery-plugin）：接力与否由路线决定
 * R1=商户/自营快递+传信者接力；R2=外部快递+传信者接力；R3=传信者/自营/外部快递直送；R4=到店自取；R5=校内跑腿。
 * R6 已取消，不出现。
 */
const ROUTE_LABELS: Record<string, string> = {
    R1: '商户/自营快递 + 拾光传信者接力',
    R2: '外部快递 + 拾光传信者接力',
    R3: '拾光传信者/自营/外部快递直送',
    R4: '到店自取',
    R5: '校内跑腿',
};
const ROUTE_PRIORITY = ['R1', 'R3', 'R2', 'R4', 'R5'];

function knownRoutes(routes: string[] | null | undefined): string[] {
    if (!routes?.length) return [];
    return ROUTE_PRIORITY.filter(r => routes.includes(r));
}

/** 店铺卡主文案：按优先级取主路线，多条时追加「等N种方式」 */
export function routeText(routes: string[] | null | undefined): string {
    const known = knownRoutes(routes);
    if (!known.length) return '暂未开通配送';
    const primary = ROUTE_LABELS[known[0]];
    return known.length > 1 ? `${primary} 等${known.length}种方式` : primary;
}

/** 店铺页/商家页全量路线文案列表（按优先级排序） */
export function routeDetail(routes: string[] | null | undefined): string[] {
    return knownRoutes(routes).map(r => ROUTE_LABELS[r]);
}

/** 店铺卡配送 tag：deliveryMinutes 有值时前缀「N分钟 ·」；无可用路线返回 null（调用方回退 routeText） */
export function deliveryTag(store: { deliveryMinutes?: number | null; routesEnabled: string[] | null | undefined }): string | null {
    const base = routeText(store.routesEnabled);
    if (base === '暂未开通配送') return null;
    const m = store.deliveryMinutes;
    return m && m > 0 ? `${m}分钟 · ${base}` : base;
}

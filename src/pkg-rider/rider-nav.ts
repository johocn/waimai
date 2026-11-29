/**
 * 骑手端导航纯函数：组卡目标选择、腾讯全程导航链接、路线面板当前站。
 * 从 rider-delivering.vue 抽出，便于单测覆盖（页面只做 uni API 调用与环境取值）。
 */

export interface RiderNavPoint {
    lat: number;
    lng: number;
    name: string;
}

export interface QqNavLabels {
    /** 店铺取货点兜底名 */
    store: string;
    /** 交接点兜底名 */
    handover: string;
    /** 收货楼栋兜底名 */
    building: string;
}

const ALIVE = ['assigned', 'in_progress'];

function deliveryStatus(order: any): string {
    return String(order?.customFields?.deliveryStatus ?? '');
}

/** 组卡导航候选：优先未取货子单（先取后送），其次在途子单；无可用子单返回 null */
export function pickGroupNavOrder(orders: any[] | null | undefined): any | null {
    const alive = (orders ?? []).filter(o => ALIVE.includes(deliveryStatus(o)));
    return alive.find(o => deliveryStatus(o) === 'assigned') ?? alive[0] ?? null;
}

function toPoint(lat: any, lng: any, name: string): RiderNavPoint | null {
    const a = lat == null || lat === '' ? NaN : Number(lat);
    const b = lng == null || lng === '' ? NaN : Number(lng);
    return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b, name } : null;
}

/**
 * 腾讯地图全程导航链接：未取货时把取货点作为唯一途经点（先取后送）。
 * 返回空串表示目标点缺失，调用方应提示并保留逐段导航。
 */
export function buildQqFullNavUrl(nav: any, key: string, labels: QqNavLabels): string {
    if (!key) return '';
    const relay = ['R1', 'R2'].includes(String(nav?.fulfillmentRoute ?? ''));
    const secondLeg = nav?.leg != null ? Number(nav.leg) === 2 : !!nav?.isSecondLeg;
    const picked = String(nav?.deliveryStatus ?? '') === 'in_progress';
    const store = toPoint(nav?.storeLat, nav?.storeLng, nav?.storeName || labels.store);
    const handover = toPoint(
        nav?.handoverPointLat,
        nav?.handoverPointLng,
        nav?.handoverPointName || labels.handover,
    );
    // 第一段送达交接点、第二段送达楼栋；未取货时把取货点作为途经点（先取后送）
    const building = toPoint(nav?.buildingLat, nav?.buildingLng, nav?.buildingName || labels.building);
    const target = relay && !secondLeg ? handover : building;
    const via = picked ? null : secondLeg ? handover : store;
    if (!target) return '';
    const enc = encodeURIComponent;
    let url = `https://apis.map.qq.com/uri/v1/routeplan?type=drive&to=${enc(target.name)}&tocoord=${target.lat},${target.lng}&referer=${enc(key)}`;
    if (via) url += `&via=${enc(via.name)}&viacoord=${via.lat},${via.lng}`;
    return url;
}

/** 当前应导航的站：站点减少（取货/送达完成）时回退到最后一站，避免索引越界 */
export function pickCurrentRouteStop<T>(stops: T[] | null | undefined, idx: number): T | null {
    const list = stops ?? [];
    if (!list.length) return null;
    const i = Number.isFinite(idx) ? Math.max(0, Math.trunc(idx)) : 0;
    return list[Math.min(i, list.length - 1)] ?? null;
}

/** 组卡导航目标：路线停靠站，或退化为单张子单 */
export type GroupNavTarget =
    | { kind: 'stop'; stop: any }
    | { kind: 'order'; order: any };

/** 路线结果是否可用于该组：组 id 必须一致且至少一站，避免切换组时串用上一组站点 */
export function isRouteUsable(plan: any, planGid: string, gid: string): boolean {
    return !!gid && planGid === gid && (plan?.stops?.length ?? 0) > 0;
}

/**
 * 组卡导航目标：路线可用 → 按序号取当前站；否则退化为单子单（未取货优先），
 * 都没有时返回 null（调用方不导航）。
 */
export function pickGroupNavTarget(
    plan: any,
    planGid: string,
    gid: string,
    idx: number,
    orders: any[] | null | undefined,
): GroupNavTarget | null {
    if (isRouteUsable(plan, planGid, gid)) {
        const stop = pickCurrentRouteStop(plan.stops, idx);
        if (stop) return { kind: 'stop', stop };
    }
    const order = pickGroupNavOrder(orders);
    return order ? { kind: 'order', order } : null;
}

/** 粗略按跨度选缩放级别：跨度越大 scale 越小（腾讯地图 scale 小=视野大） */
function scaleForSpanKm(km: number): number {
    if (km > 50) return 9;
    if (km > 20) return 10;
    if (km > 10) return 11;
    if (km > 5) return 12;
    if (km > 2) return 13;
    if (km > 1) return 14;
    if (km > 0.5) return 15;
    if (km > 0.2) return 16;
    if (km > 0.1) return 17;
    return 18;
}

/**
 * 全程路线地图视野：按折线经纬度包围盒取中心与缩放级别。
 * 空/全非法坐标返回 null（调用方展示占位）；单点按街区级视野。
 */
export function trackMapView(
    points: Array<{ lat: number; lng: number }> | null | undefined,
): { lat: number; lng: number; scale: number } | null {
    const list = (points ?? []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lng));
    if (!list.length) return null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of list) {
        minLat = Math.min(minLat, p.lat);
        maxLat = Math.max(maxLat, p.lat);
        minLng = Math.min(minLng, p.lng);
        maxLng = Math.max(maxLng, p.lng);
    }
    const lat = (minLat + maxLat) / 2;
    const lng = (minLng + maxLng) / 2;
    // 经度跨度按纬度余弦折算成公里，避免高纬度显示偏窄
    const lngSpanKm = (maxLng - minLng) * 111 * Math.cos((lat * Math.PI) / 180);
    const latSpanKm = (maxLat - minLat) * 111;
    const km = Math.max(latSpanKm, Math.abs(lngSpanKm));
    return { lat, lng, scale: km <= 0 ? 16 : scaleForSpanKm(km) };
}

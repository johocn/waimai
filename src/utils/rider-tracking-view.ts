// 订单跟踪页视图模型：纯函数，便于 Vitest 直接覆盖
// 页面只负责把这里的结果翻译成 i18n 文案与 uni 组件属性。
import { isExceptionFinal, isNoRiderFinal } from './timeline';

export type TerminalKey = '' | 'Cancelled' | 'Delivered' | 'ExceptionPending' | 'ExceptionDone' | 'NoRider';

export interface FulfillmentSnapshotLike {
    statusKey: string;
    statusText?: string;
    eta?: { minutes: number; overdueMinutes: number; source: string } | null;
    flags?: { canUrge?: boolean; isTerminal?: boolean; isDelayed?: boolean } | null;
    timeline?: Array<{ key: string; label: string; done: boolean; active: boolean }> | null;
}

export interface LatLng { lat: number; lng: number }
export interface TrackPoint { latitude: number; longitude: number }

/** 终态判定：统一投影优先，未拿到投影时按旧字段兜底 */
export function deriveTerminal(
    snapshot: FulfillmentSnapshotLike | null | undefined,
    orderState: string | null | undefined,
    deliveryStatus: string | null | undefined,
    hallStatus: string | null | undefined,
): TerminalKey {
    if (snapshot) {
        switch (snapshot.statusKey) {
            case 'cancelled': return 'Cancelled';
            case 'delivered': return 'Delivered';
            case 'exception': return 'ExceptionPending';
            case 'exception_done': return 'ExceptionDone';
            case 'no_rider': return 'NoRider';
            default: return '';
        }
    }
    if (orderState === 'Cancelled') return 'Cancelled';
    if (deliveryStatus === 'delivered') return 'Delivered';
    if (deliveryStatus === 'exception') {
        return isExceptionFinal(hallStatus ?? null) ? 'ExceptionDone' : 'ExceptionPending';
    }
    if (isNoRiderFinal(hallStatus ?? null)) return 'NoRider';
    return '';
}

export type EtaView =
    | { kind: 'terminal' }
    | { kind: 'overdue'; minutes: number }
    | { kind: 'minutes'; minutes: number }
    | { kind: 'soon' }
    | { kind: 'relay' }
    | { kind: 'waiting' }
    | { kind: 'matching' };

/**
 * ETA 展示优先级：终态 → 超时 → 骑手/承诺剩余分钟 → 接力/等待/匹配。
 * 页面按 kind 映射到对应 i18n key。
 */
export function deriveEtaView(args: {
    snapshot?: FulfillmentSnapshotLike | null;
    terminal: TerminalKey;
    relayWaiting: boolean;
    riderEtaMinutes?: number | null;
    hasRider: boolean;
}): EtaView {
    const { snapshot, terminal, relayWaiting, riderEtaMinutes, hasRider } = args;
    if (snapshot) {
        if (snapshot.flags?.isTerminal) return { kind: 'terminal' };
        if (snapshot.flags?.isDelayed && (snapshot.eta?.overdueMinutes ?? 0) > 0) {
            return { kind: 'overdue', minutes: snapshot.eta?.overdueMinutes ?? 0 };
        }
        if (snapshot.eta?.source === 'rider' || snapshot.eta?.source === 'promised') {
            const minutes = snapshot.eta?.minutes ?? 0;
            return minutes <= 0 ? { kind: 'soon' } : { kind: 'minutes', minutes };
        }
    }
    if (terminal) return { kind: 'terminal' };
    if (relayWaiting) return { kind: 'relay' };
    if (riderEtaMinutes == null) return { kind: hasRider ? 'waiting' : 'matching' };
    return riderEtaMinutes === 0 ? { kind: 'soon' } : { kind: 'minutes', minutes: riderEtaMinutes };
}

/** 催单按钮：投影 flags 优先，未拿到投影时按旧配送态兜底 */
export function deriveCanUrge(
    snapshot: FulfillmentSnapshotLike | null | undefined,
    terminal: TerminalKey,
    deliveryStatus: string | null | undefined,
): boolean {
    if (snapshot?.flags) return !!snapshot.flags.canUrge;
    if (terminal) return false;
    return ['assigned', 'in_progress'].includes(deliveryStatus ?? '');
}

/** 后端节点 key → i18n key（未知 key 直接用后端 label） */
export const STEP_LABEL_KEY: Record<string, string> = {
    placed: 'stepPlaced',
    paid: 'stepPaid',
    merchant_accept: 'stepMerchant',
    leg1_arrive: 'stepLeg1',
    handover: 'stepHandover',
    rider_assign: 'timelineAssigned',
    rider_pickup: 'timelinePicked',
    delivering: 'timelineDelivering',
    delivered: 'timelineDelivered',
};

export interface StepView {
    key: string;
    labelKey?: string;
    label?: string;
    done: boolean;
    active: boolean;
}

/** 时间线：优先统一投影，缺失时按 deliveryStatus 渲染旧四节点 */
export function deriveSteps(
    snapshot: FulfillmentSnapshotLike | null | undefined,
    deliveryStatus: string | null | undefined,
): StepView[] {
    if (snapshot?.timeline?.length) {
        return snapshot.timeline.map((n) => ({
            key: n.key,
            labelKey: STEP_LABEL_KEY[n.key],
            label: n.label,
            done: n.done,
            active: n.active,
        }));
    }
    const s = deliveryStatus ?? '';
    const picked = s === 'in_progress' || s === 'delivered';
    const delivered = s === 'delivered';
    return [
        { key: 'assigned', labelKey: 'timelineAssigned', done: !!s, active: s === 'assigned' },
        { key: 'picked', labelKey: 'timelinePicked', done: picked, active: false },
        { key: 'delivering', labelKey: 'timelineDelivering', done: delivered, active: s === 'in_progress' },
        { key: 'delivered', labelKey: 'timelineDelivered', done: delivered, active: false },
    ];
}

/** 距离格式：<1km 用米，否则千米保留 1 位小数 */
export function formatDistance(meters: number | null | undefined): string {
    if (meters == null) return '';
    return meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`;
}

/** 更新时间：<5s 视为「刚刚」，否则返回秒数；从未更新返回 null */
export function updatedAgo(nowMs: number, lastAtMs: number): { just: boolean; seconds: number } | null {
    if (!lastAtMs) return null;
    const seconds = Math.max(0, Math.floor((nowMs - lastAtMs) / 1000));
    return { just: seconds < 5, seconds };
}

/** 地图缩放：按骑手到楼栋距离分档 */
export function deriveMapScale(distanceMeters: number | null | undefined): number {
    const d = distanceMeters;
    if (d == null) return 16;
    if (d < 400) return 17;
    if (d < 1200) return 16;
    if (d < 3000) return 14;
    return 12;
}

/** 球面直线距离（米） */
export function metersBetween(a: LatLng, b: LatLng): number {
    const R = 6371000;
    const rad = (d: number) => (d * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

/** 地图中心：两点取中点，并南移抽屉遮挡高度的一半，保证两点落在可视区 */
export function deriveMapCenter(
    loc: LatLng | null | undefined,
    dest: LatLng | null | undefined,
    scale: number,
    sheetCoverPx = 220,
): LatLng {
    let mid: LatLng;
    if (loc && dest) mid = { lat: (loc.lat + dest.lat) / 2, lng: (loc.lng + dest.lng) / 2 };
    else mid = loc ?? dest ?? { lat: 0, lng: 0 };
    const mpp = (156543.03392 * Math.cos((mid.lat * Math.PI) / 180)) / 2 ** scale;
    const shiftLat = ((sheetCoverPx / 2) * mpp) / 111320;
    return { lat: mid.lat - shiftLat, lng: mid.lng };
}

/**
 * 追加轨迹点：与上一点距离 >8m 才记录，最多保留 60 个点（原地修改并返回）。
 * 位移去抖用于过滤 GPS 抖动，避免折线锯齿。
 */
export function appendTrackPoint(points: TrackPoint[], loc: LatLng): TrackPoint[] {
    const last = points[points.length - 1];
    if (!last || metersBetween({ lat: last.latitude, lng: last.longitude }, loc) > 8) {
        points.push({ latitude: loc.lat, longitude: loc.lng });
        if (points.length > 60) points.shift();
    }
    return points;
}

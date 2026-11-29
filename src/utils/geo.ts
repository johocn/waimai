/** 定位与距离工具：首页店铺排序、结算就近选楼共用。坐标统一按 gcj02 处理。 */

export interface GeoPoint {
    lat: number;
    lng: number;
}

const CACHE_KEY = 'geo_position_v1';
const CACHE_TTL_MS = 10 * 60_000;
const LOCATION_TIMEOUT_MS = 4000;

/** 读取 10 分钟内的定位缓存；过期/损坏返回 null */
export function readCachedPosition(): GeoPoint | null {
    try {
        const raw = uni.getStorageSync(CACHE_KEY);
        const v = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
        const lat = Number(v?.lat);
        const lng = Number(v?.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        if (Date.now() - Number(v?.at || 0) > CACHE_TTL_MS) return null;
        return { lat, lng };
    } catch {
        return null;
    }
}

/** 获取当前定位：优先缓存；失败/拒绝/超时返回 null（调用方降级，不阻断页面） */
export async function getCurrentPosition(force = false): Promise<GeoPoint | null> {
    if (!force) {
        const cached = readCachedPosition();
        if (cached) return cached;
    }
    return new Promise<GeoPoint | null>(resolve => {
        let done = false;
        const finish = (p: GeoPoint | null) => {
            if (done) return;
            done = true;
            resolve(p);
        };
        const timer = setTimeout(() => finish(null), LOCATION_TIMEOUT_MS);
        uni.getLocation({
            type: 'gcj02',
            isHighAccuracy: false,
            success: (res: any) => {
                clearTimeout(timer);
                const lat = Number(res?.latitude);
                const lng = Number(res?.longitude);
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) return finish(null);
                try {
                    uni.setStorageSync(CACHE_KEY, JSON.stringify({ lat, lng, at: Date.now() }));
                } catch {
                    /* 存储失败不影响本次使用 */
                }
                finish({ lat, lng });
            },
            fail: () => {
                clearTimeout(timer);
                finish(null);
            },
        } as any);
    });
}

/** 球面直线距离（米），校园短距离估算足够 */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
    const R = 6371000;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
}

/** 计算点到带坐标对象的距离；坐标缺失返回 null */
export function distanceMeters(point: GeoPoint, item: { lat?: number | null; lng?: number | null }): number | null {
    if (item?.lat == null || item?.lng == null) return null;
    const lat = Number(item.lat);
    const lng = Number(item.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return haversineMeters(point, { lat, lng });
}

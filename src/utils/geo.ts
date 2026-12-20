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

/** 逆地理结果：省/市/区 + 街道门牌（用于收货地址「定位自动带出省市区」） */
export interface GeoAddress {
    province: string;
    city: string;
    district: string;
    /** 街道 + 门牌号，如「大学东路100号」；POI 场景可能为空 */
    street: string;
    /** 完整可读地址（腾讯返回的推荐地址） */
    formatted: string;
}

/** 腾讯地图 Key：与 main.ts 共用构建期变量，未配置时逆地理直接跳过（表单仍可手填） */
const QQMAP_KEY = ((import.meta as any).env?.VITE_QQMAP_KEY as string | undefined) || '';
const REVERSE_CACHE: Map<string, { at: number; value: GeoAddress }> = new Map();
const REVERSE_TTL_MS = 10 * 60_000;
const REVERSE_TIMEOUT_MS = 5000;

function reverseCacheKey(point: GeoPoint): string {
    // 约 11m 精度做缓存键，避免同一点重复请求
    return `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
}

function readReverseCache(point: GeoPoint): GeoAddress | null {
    const hit = REVERSE_CACHE.get(reverseCacheKey(point));
    if (!hit) return null;
    if (Date.now() - hit.at > REVERSE_TTL_MS) {
        REVERSE_CACHE.delete(reverseCacheKey(point));
        return null;
    }
    return hit.value;
}

/** 腾讯逆地理返回体 → GeoAddress；字段缺失时降级为空串 */
function toGeoAddress(payload: any): GeoAddress | null {
    const result = payload?.result;
    if (!result) return null;
    const comp = result.address_component || {};
    const street = `${comp.street || ''}${comp.street_number || ''}`.trim();
    return {
        province: String(comp.province || ''),
        city: String(comp.city || ''),
        district: String(comp.district || ''),
        street,
        formatted: String(result.formatted_addresses?.recommend || result.address || ''),
    };
}

/** H5：JSONP 请求（apis.map.qq.com 不支持可靠 CORS，浏览器侧用 JSONP） */
function jsonpReverse(point: GeoPoint, key: string): Promise<any> {
    return new Promise<any>(resolve => {
        if (typeof document === 'undefined') return resolve(null);
        const cb = `__qqmap_rev_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
        const script = document.createElement('script');
        let done = false;
        const finish = (payload: any) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            delete (window as any)[cb];
            script.remove();
            resolve(payload);
        };
        const timer = setTimeout(() => finish(null), REVERSE_TIMEOUT_MS);
        (window as any)[cb] = (payload: any) => finish(payload);
        script.onerror = () => finish(null);
        script.src = `https://apis.map.qq.com/ws/geocoder/v1/?location=${point.lat},${point.lng}&key=${key}&get_poi=0&output=jsonp&callback=${cb}`;
        document.head.appendChild(script);
    });
}

/** 非 H5（小程序/App）：走 uni.request */
function requestReverse(point: GeoPoint, key: string): Promise<any> {
    return new Promise<any>(resolve => {
        uni.request({
            url: `https://apis.map.qq.com/ws/geocoder/v1/?location=${point.lat},${point.lng}&key=${key}&get_poi=0`,
            timeout: REVERSE_TIMEOUT_MS,
            success: (res: any) => resolve(res?.data ?? null),
            fail: () => resolve(null),
        } as any);
    });
}

/**
 * 正向地理编码：把收货地址文本解析成坐标，作为地图选点的初始中心。
 * 失败返回 null（选点面板退化为按定位/默认中心打开），不阻断下单。
 */
export async function forwardGeocode(address: string): Promise<GeoPoint | null> {
    const text = String(address ?? '').trim();
    if (!text || !QQMAP_KEY) return null;
    const url = `https://apis.map.qq.com/ws/geocoder/v1/?address=${encodeURIComponent(text)}&key=${QQMAP_KEY}`;
    let payload: any = null;
    // #ifdef H5
    payload = await new Promise<any>(resolve => {
        if (typeof document === 'undefined') return resolve(null);
        const cb = `__qqmap_fwd_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
        const script = document.createElement('script');
        let done = false;
        const finish = (data: any) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            delete (window as any)[cb];
            script.remove();
            resolve(data);
        };
        const timer = setTimeout(() => finish(null), REVERSE_TIMEOUT_MS);
        (window as any)[cb] = (data: any) => finish(data);
        script.onerror = () => finish(null);
        script.src = `${url}&output=jsonp&callback=${cb}`;
        document.head.appendChild(script);
    });
    // #endif
    // #ifndef H5
    payload = await new Promise<any>(resolve => {
        uni.request({
            url,
            timeout: REVERSE_TIMEOUT_MS,
            success: (res: any) => resolve(res?.data ?? null),
            fail: () => resolve(null),
        } as any);
    });
    // #endif
    const loc = payload?.result?.location;
    const lat = Number(loc?.lat);
    const lng = Number(loc?.lng);
    if (Number(payload?.status) !== 0 || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
}

/**
 * 逆地理：把坐标解析成省/市/区与街道门牌。
 * 未配置 Key、网络失败、接口报错都返回 null，调用方保持手填流程不受阻断。
 */
export async function reverseGeocode(point: GeoPoint): Promise<GeoAddress | null> {
    if (!point || !QQMAP_KEY) return null;
    const cached = readReverseCache(point);
    if (cached) return cached;
    let payload: any = null;
    // #ifdef H5
    payload = await jsonpReverse(point, QQMAP_KEY);
    // #endif
    // #ifndef H5
    payload = await requestReverse(point, QQMAP_KEY);
    // #endif
    if (!payload || Number(payload.status) !== 0) return null;
    const addr = toGeoAddress(payload);
    if (!addr) return null;
    REVERSE_CACHE.set(reverseCacheKey(point), { at: Date.now(), value: addr });
    return addr;
}

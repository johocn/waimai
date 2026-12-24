/** 定位与距离工具：首页店铺排序、结算就近选楼共用。坐标统一按 gcj02 处理。 */

export interface GeoPoint {
    lat: number;
    lng: number;
    /** 定位精度（米）：浏览器/IP 定位才有；缺省表示未提供（如微信 JS-SDK） */
    accuracy?: number;
}

const CACHE_KEY = 'geo_position_v1';
const CACHE_TTL_MS = 10 * 60_000;
/** 浏览器定位首次要弹授权，4s 在真实手机上经常提前判超时；高精度首次取点也需要更久 */
const LOCATION_TIMEOUT_MS = 12000;

/** 读取 10 分钟内的定位缓存；过期/损坏返回 null */
export function readCachedPosition(): GeoPoint | null {
    try {
        const raw = uni.getStorageSync(CACHE_KEY);
        const v = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
        const lat = Number(v?.lat);
        const lng = Number(v?.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        if (Date.now() - Number(v?.at || 0) > CACHE_TTL_MS) return null;
        const accuracy = Number(v?.accuracy);
        return Number.isFinite(accuracy) && accuracy > 0 ? { lat, lng, accuracy } : { lat, lng };
    } catch {
        return null;
    }
}

/** 写定位缓存（失败不影响本次使用） */
function cachePosition(p: GeoPoint): void {
    try {
        const payload: any = { lat: p.lat, lng: p.lng, at: Date.now() };
        if (Number.isFinite(p.accuracy)) payload.accuracy = p.accuracy;
        uni.setStorageSync(CACHE_KEY, JSON.stringify(payload));
    } catch {
        /* 存储失败不影响本次使用 */
    }
}

export type GeoLocateFailureReason = 'denied' | 'timeout' | 'unavailable';

export interface GeoLocateResult {
    point: GeoPoint | null;
    /** point 为 null 时的原因；denied 表示微信/浏览器/小程序定位权限被拒绝，页面应引导手动选择或去授权 */
    reason: GeoLocateFailureReason | null;
}

function isDeniedLocateError(err: any): boolean {
    const msg = String(err?.errMsg ?? err?.message ?? err ?? '');
    return /auth\s*deny|authorize|permission|denied|拒绝|权限/i.test(msg);
}

/** 浏览器定位权限状态（仅 H5 有 Permissions API；不支持时按未知处理，不影响定位） */
async function geolocationPermissionDenied(): Promise<boolean> {
    // #ifdef H5
    try {
        const perms = (globalThis as any)?.navigator?.permissions;
        if (perms?.query) {
            const status: any = await Promise.race([
                perms.query({ name: 'geolocation' }),
                new Promise(resolve => setTimeout(() => resolve(null), 300)),
            ]);
            if (String(status?.state || '') === 'denied') return true;
        }
    } catch {
        /* Safari/旧浏览器不支持 query 或拒绝 name 参数：忽略 */
    }
    // #endif
    return false;
}

/** 进行中的定位请求：首页/结算/骑手导航并发调用时共享同一次定位，避免重复弹授权与重复等待 */
let inflight: Promise<GeoLocateResult> | null = null;

/**
 * 获取当前定位并带失败原因：优先缓存；微信内优先 JS-SDK（最可靠），再退浏览器定位/uni-h5 腾讯 IP 粗定位兜底。
 * 调用方可用 reason 区分「权限被拒」与「超时/不可用」，给出授权引导或手动选择楼栋。
 */
export async function getCurrentPositionDetailed(force = false): Promise<GeoLocateResult> {
    if (!force) {
        const cached = readCachedPosition();
        if (cached) return { point: cached, reason: null };
    }
    if (inflight) return inflight;
    const task = (async (): Promise<GeoLocateResult> => {
        let denied = false;
        // #ifdef H5
        try {
            // 微信浏览器的 navigator.geolocation 常被拒；JS-SDK getLocation 走公众号授权，成功率明显更高。
            // 签名请求/JS-SDK 初始化也可能挂起：超过 5s 就视为不可用，转浏览器定位，避免自动定位一直转圈。
            const { getWxLocationDetailed } = await import('./wechat');
            const wxRes = await Promise.race([
                getWxLocationDetailed(),
                new Promise<{ point: null; denied: boolean }>(resolve => setTimeout(() => resolve({ point: null, denied: false }), 5000)),
            ]);
            if (wxRes.point) {
                cachePosition(wxRes.point);
                return { point: wxRes.point, reason: null };
            }
            if (wxRes.denied) denied = true;
        } catch {
            /* 非微信/签名不可用：继续走浏览器定位 */
        }
        // #endif
        let timedOut = false;
        let deniedByUni = false;
        const point = await new Promise<GeoPoint | null>(resolve => {
            let done = false;
            const finish = (p: GeoPoint | null) => {
                if (done) return;
                done = true;
                resolve(p);
            };
            const timer = setTimeout(() => {
                timedOut = true;
                finish(null);
            }, LOCATION_TIMEOUT_MS);
            uni.getLocation({
                type: 'gcj02',
                // 浏览器定位要 GPS 精度：默认粗定位会把详细地址带到几百米外的路口
                isHighAccuracy: true,
                highAccuracyExpireTime: LOCATION_TIMEOUT_MS - 1000,
                success: (res: any) => {
                    clearTimeout(timer);
                    const lat = Number(res?.latitude);
                    const lng = Number(res?.longitude);
                    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return finish(null);
                    // 精度差也要用：微信/部分浏览器只能给到 IP 粗定位（甚至不带 accuracy），
                    // 直接丢弃会让「自动定位」整体失败；改为照常回填，由调用方根据 accuracy 提示核对。
                    const p: GeoPoint = { lat, lng };
                    const accuracy = Number(res?.accuracy);
                    if (Number.isFinite(accuracy) && accuracy > 0) p.accuracy = accuracy;
                    cachePosition(p);
                    finish(p);
                },
                fail: (err: any) => {
                    clearTimeout(timer);
                    if (isDeniedLocateError(err)) deniedByUni = true;
                    finish(null);
                },
            } as any);
        });
        if (point) return { point, reason: null };
        if (denied || deniedByUni || await geolocationPermissionDenied()) {
            return { point: null, reason: 'denied' };
        }
        if (timedOut) return { point: null, reason: 'timeout' };
        return { point: null, reason: 'unavailable' };
    })();
    inflight = task;
    try {
        return await task;
    } finally {
        if (inflight === task) inflight = null;
    }
}

/** 获取当前定位：失败/拒绝/超时返回 null（调用方降级，不阻断页面） */
export async function getCurrentPosition(force = false): Promise<GeoPoint | null> {
    return (await getCurrentPositionDetailed(force)).point;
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

/** 在一组带坐标的地点中找离当前位置最近的一个（坐标缺失的条目跳过；无定位/无坐标返回 null） */
export function findNearestByPosition<T extends { lat?: number | null; lng?: number | null }>(
    pos: GeoPoint | null,
    places: T[],
): { item: T; distance: number } | null {
    if (!pos || !Array.isArray(places)) return null;
    let best: { item: T; distance: number } | null = null;
    for (const item of places) {
        const d = distanceMeters(pos, item);
        if (d == null) continue;
        if (!best || d < best.distance) best = { item, distance: d };
    }
    return best;
}

/** 标注送达点：默认中心来源（按优先级从高到低） */
export type MarkCenterSource = 'initial' | 'address' | 'target' | 'position' | 'default';

/** 兜底中心：收货地址解析、配送目标、定位都拿不到时的最后中心（长春人民广场），仅避免地图白屏 */
export const MARK_DEFAULT_CENTER: GeoPoint = { lat: 43.8171, lng: 125.3235 };

/** 坐标是否可用（有限数且在经纬度范围内），后端 setDeliveryTarget 同口径 */
export function isValidPoint(p: GeoPoint | null | undefined): p is GeoPoint {
    const lat = Number(p?.lat);
    const lng = Number(p?.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
        && !(lat === 0 && lng === 0);
}

/**
 * 选点面板初始中心：按优先级取第一个可用坐标 —— 上次标注 → 收货地址解析 → 配送目标(店铺)
 * → 当前定位 → 默认中心。抽成纯函数便于单测，UI 只负责把候选算出来。
 */
export function pickMarkCenter(
    candidates: Array<{ source: MarkCenterSource; point?: GeoPoint | null }>,
): { source: MarkCenterSource; point: GeoPoint } {
    for (const c of candidates) {
        if (isValidPoint(c.point)) return { source: c.source, point: { lat: Number(c.point.lat), lng: Number(c.point.lng) } };
    }
    return { source: 'default', point: { ...MARK_DEFAULT_CENTER } };
}


/** 逆地理结果：省/市/区 + 街道门牌 + 小区 POI（用于收货地址「定位自动带出省市区」） */
export interface GeoAddress {
    province: string;
    city: string;
    district: string;
    /** 街道 + 门牌号，如「大学东路100号」；POI 场景可能为空 */
    street: string;
    /** 完整可读地址（腾讯返回的推荐地址） */
    formatted: string;
    /** 最近的住宅类 POI（小区/公寓/宿舍/楼栋）名称；没有则为空 */
    poi?: string;
    /** 回填详细地址用的文本：住宅 POI 优先，其次街道门牌，最后推荐地址 */
    detail?: string;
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

/** 住宅类 POI 分类（腾讯 category 形如「住宅区:住宅小区」） */
const POI_RESIDENTIAL_CATEGORY = /住宅|小区|宿舍|公寓/;
/** 分类缺失时按名称兜底识别住宅/楼栋 */
const POI_RESIDENTIAL_NAME = /(小区|花园|家园|公寓|宿舍|新村|号楼|栋|幢|苑)/;
/** 楼栋级 POI 名称（如「长安路红旗小区-271栋」「XX花园3号楼」） */
const POI_BUILDING_NAME = /(\d+\s*号楼|-\d+\s*(-\d+\s*)?栋|\d+\s*栋|幢)/;
/** 超过该距离的 POI 不再认为是「脚下这栋」：GPS 误差可能把隔壁小区也算进来 */
const POI_MAX_DISTANCE_M = 150;
/** 同小区楼栋 POI 的取信距离：再远就可能选到隔壁楼栋 */
const POI_BUILDING_MAX_DISTANCE_M = 60;

/**
 * 从腾讯逆地理（get_poi=1）里挑住宅 POI，优先精确到楼栋。
 * - 只取住宅类：附近可能是政府机关/公司/餐饮，拿它们当详细地址会把顾客导到隔壁楼；
 * - 有同一小区的楼栋 POI（如「XX小区-3栋」，≤60m）时用它，比只回填小区名更接近真实送达点。
 */
export function pickResidentialPoi(result: any, maxDistance = POI_MAX_DISTANCE_M): any | null {
    const pois: any[] = Array.isArray(result?.pois) ? result.pois : [];
    const candidates: Array<{ poi: any; title: string; distance: number }> = [];
    for (const p of pois) {
        const title = String(p?.title || '').trim();
        if (!title) continue;
        const category = String(p?.category || '');
        if (!POI_RESIDENTIAL_CATEGORY.test(category) && !POI_RESIDENTIAL_NAME.test(title)) continue;
        const distance = Number(p?._distance);
        if (Number.isFinite(distance) && distance > maxDistance) continue;
        candidates.push({ poi: p, title, distance: Number.isFinite(distance) ? distance : 0 });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => a.distance - b.distance);
    // 小区本体（标题不带楼栋号）优先作为「所属小区」
    const compound = candidates.find(c => !POI_BUILDING_NAME.test(c.title));
    if (!compound) return candidates[0].poi;
    const building = candidates.find(c => c !== compound
        && POI_BUILDING_NAME.test(c.title)
        && c.title.includes(compound.title)
        && c.distance <= POI_BUILDING_MAX_DISTANCE_M);
    return (building || compound).poi;
}

/**
 * 腾讯逆地理返回体 → GeoAddress；字段缺失时降级为空串。
 * detail 优先住宅 POI：过去直接用「街道+门牌」，在地图上对准小区楼栋也会回填「政兴路」这种路名。
 */
export function toGeoAddress(payload: any): GeoAddress | null {
    const result = payload?.result;
    if (!result) return null;
    const comp = result.address_component || {};
    const streetName = String(comp.street || '').trim();
    const streetNumber = String(comp.street_number || '').trim();
    // 腾讯的 street_number 常已含街道名（「多福街319号」），再拼一次会变成「多福街多福街319号」
    const street = streetNumber
        ? (streetName && !streetNumber.startsWith(streetName) ? `${streetName}${streetNumber}` : streetNumber)
        : streetName;
    const formatted = String(
        result.formatted_addresses?.recommend || result.formatted_addresses?.rough || result.address || '',
    ).trim();
    let poi = String(pickResidentialPoi(result)?.title || '').trim();
    // get_poi 没有住宅结果时，landmark_l2 若是小区名也能用（政府机关/写字楼等仍忽略）
    if (!poi) {
        const landmark = String(result.address_reference?.landmark_l2?.title || '').trim();
        if (landmark && POI_RESIDENTIAL_NAME.test(landmark)) poi = landmark;
    }
    return {
        province: String(comp.province || ''),
        city: String(comp.city || ''),
        district: String(comp.district || ''),
        street,
        formatted,
        poi,
        detail: poi || street || formatted,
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
        script.src = `https://apis.map.qq.com/ws/geocoder/v1/?location=${point.lat},${point.lng}&key=${key}&get_poi=1&output=jsonp&callback=${cb}`;
        document.head.appendChild(script);
    });
}

/** 非 H5（小程序/App）：走 uni.request */
function requestReverse(point: GeoPoint, key: string): Promise<any> {
    return new Promise<any>(resolve => {
        uni.request({
            url: `https://apis.map.qq.com/ws/geocoder/v1/?location=${point.lat},${point.lng}&key=${key}&get_poi=1`,
            timeout: REVERSE_TIMEOUT_MS,
            success: (res: any) => resolve(res?.data ?? null),
            fail: () => resolve(null),
        } as any);
    });
}

/**
 * 腾讯地图接口失败原因。
 * 2026-12 实测：生产 key 未授权 www.lindabang.cn 时接口返回 status=110，
 * 旧代码只返回 null，页面上统一提示「定位失败」，把「key 未授权」误报成「定位失败」，
 * 用户无从判断该改权限还是改地址。这里把原因带出来，交给 UI 分别提示。
 */
export type GeoFailReason = 'no_key' | 'unauthorized' | 'quota' | 'not_found' | 'request_failed';

export interface GeoLookup<T> {
    value: T | null;
    /** value 为 null 时的原因；null 表示未发起请求或无失败（如入参为空） */
    reason: GeoFailReason | null;
}

/** 腾讯 status → 失败原因（110/111/112/113/199 都属于 key 或来源域名未授权） */
export function geoFailReasonFromStatus(status: unknown): GeoFailReason {
    // null/undefined 是「没有响应体」（网络失败/JSONP 超时），不能当成 status=0
    if (status === null || status === undefined || status === '') return 'request_failed';
    const s = Number(status);
    if ([110, 111, 112, 113, 199].includes(s)) return 'unauthorized';
    // 120=每秒请求超限，121=当日调用量已达上限：key 有效但配额用尽，与网络故障要分开提示
    if (s === 120 || s === 121) return 'quota';
    if (s === 0) return 'not_found';
    return 'request_failed';
}

/** 失败原因 → i18n key，避免各页面各自映射文案 */
export function geoFailHintKey(reason: GeoFailReason | null): string {
    switch (reason) {
        case 'no_key': return 'checkout.geoNoKey';
        case 'unauthorized': return 'checkout.geoUnauthorized';
        case 'quota': return 'checkout.geoQuota';
        case 'not_found': return 'checkout.geoNotFound';
        case 'request_failed': return 'checkout.geoRequestFailed';
        default: return 'checkout.autofillFail';
    }
}

/**
 * 正向地理编码：把收货地址文本解析成坐标，作为地图选点的初始中心。
 * 失败返回 null（选点面板退化为按定位/默认中心打开），不阻断下单。
 */
export async function forwardGeocode(address: string): Promise<GeoPoint | null> {
    return (await forwardGeocodeEx(address)).value;
}

export async function forwardGeocodeEx(address: string): Promise<GeoLookup<GeoPoint>> {
    const text = String(address ?? '').trim();
    if (!text) return { value: null, reason: null };
    if (!QQMAP_KEY) return { value: null, reason: 'no_key' };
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
    if (!payload) return { value: null, reason: 'request_failed' };
    const status = Number(payload?.status);
    if (status !== 0) return { value: null, reason: geoFailReasonFromStatus(status) };
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { value: null, reason: 'not_found' };
    return { value: { lat, lng }, reason: null };
}

/**
 * 逆地理：把坐标解析成省/市/区与街道门牌。
 * 未配置 Key、网络失败、接口报错都返回 null，调用方保持手填流程不受阻断。
 */
export async function reverseGeocode(point: GeoPoint): Promise<GeoAddress | null> {
    return (await reverseGeocodeEx(point)).value;
}

export async function reverseGeocodeEx(point: GeoPoint): Promise<GeoLookup<GeoAddress>> {
    if (!point) return { value: null, reason: null };
    if (!QQMAP_KEY) return { value: null, reason: 'no_key' };
    const cached = readReverseCache(point);
    if (cached) return { value: cached, reason: null };
    let payload: any = null;
    // #ifdef H5
    payload = await jsonpReverse(point, QQMAP_KEY);
    // #endif
    // #ifndef H5
    payload = await requestReverse(point, QQMAP_KEY);
    // #endif
    if (!payload) return { value: null, reason: 'request_failed' };
    const status = Number(payload?.status);
    if (status !== 0) return { value: null, reason: geoFailReasonFromStatus(status) };
    const addr = toGeoAddress(payload);
    if (!addr) return { value: null, reason: 'not_found' };
    REVERSE_CACHE.set(reverseCacheKey(point), { at: Date.now(), value: addr });
    return { value: addr, reason: null };
}

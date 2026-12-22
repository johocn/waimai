/**
 * 导航模块 · 骑手定位（五级兜底）。
 *
 * 生产问题：无论第一段还是全程导航，微信内/部分 H5 都出现「骑手当前位置无法定位」，
 * 导致地图起点为空、路线从错误位置规划。这里把定位收口成一条显式的降级链：
 *
 *   1. 本机缓存（默认 2 分钟）—— 避免每次点导航都等定位
 *   2. 微信内置浏览器 JS-SDK（公众号授权，微信里成功率最高）
 *   3. 浏览器 geolocation（原始 wgs84，按 GCJ02 纠偏，否则路线偏 100~700m）
 *   4. uni / wx.getLocation（小程序·App 正路；失败给出 openSetting 授权引导）
 *   5. 后端最后上报位置（订单 customFields.riderLat/riderLng）
 *   6. 交接点 / 店铺坐标（近似点，明确标记，UI 提示骑手核对）
 *   7. 手填地址正地理编码（可选，由页面注入）
 *
 * 全链路失败返回 null，调用方降级为「复制地址」，不允许白屏或静默失败。
 * 探针可注入，链路的顺序/超时/纠偏全部可单测（tests/nav-locate.spec.ts）。
 */

import { toGeoPoint, wgs84ToGcj02, type GeoPoint } from './coords';
import { isH5Runtime, storageGetRaw, storageRemove, storageSetRaw, uniApi } from './platform';

export type LocateSource = 'cache' | 'wx-jssdk' | 'browser' | 'uni' | 'geo' | 'backend' | 'fallback' | 'geocode';

export type LocateFailReason = 'empty' | 'denied' | 'timeout' | 'budget' | 'error';

export interface LocatedPoint extends GeoPoint {
    source: LocateSource;
    /** 非设备真实定位（后端旧位置/交接点/地址编码），UI 需提示骑手核对 */
    approximate: boolean;
}

export interface LocateAttempt {
    source: LocateSource;
    ok: boolean;
    reason?: LocateFailReason;
}

export interface LocateResult {
    point: LocatedPoint | null;
    /** 每级探针的结果，用于诊断与「定位权限被拒」等分支提示 */
    attempts: LocateAttempt[];
}

export type LocateProbe = () => GeoPoint | null | Promise<GeoPoint | null>;

export interface LocateProviders {
    cache?: LocateProbe;
    wxJssdk?: LocateProbe;
    browser?: LocateProbe;
    uni?: LocateProbe;
    /** H5 复用 utils/geo.ts::getCurrentPosition（微信 JS-SDK → geolocation → 腾讯 IP 兜底，与结算页同口径） */
    geo?: LocateProbe;
    backend?: LocateProbe;
    fallback?: LocateProbe;
    geocode?: LocateProbe;
}

export interface LocateStep {
    source: LocateSource;
    probe: LocateProbe;
    /** 探针返回的坐标系：wgs84 会自动纠偏到 gcj02 */
    coord?: 'gcj02' | 'wgs84';
    /** 设备真实定位才写本机缓存（后端/交接点坐标写进去会污染后续导航） */
    cacheable?: boolean;
    /** 近似点：不是骑手当前真实位置 */
    approximate?: boolean;
    /** 锚点级（后端最后位置/取货点/地址反查）：不依赖设备权限，预算耗尽也必须执行 */
    anchor?: boolean;
}

/* ===== 本机缓存（导航模块自有 key，不与其他业务的定位缓存混用） ===== */

const CACHE_KEY = 'nav_origin_v1';
/** 导航起点缓存有效期：超过后重新取一次，避免用几分钟前的位置规划路线 */
export const NAV_CACHE_TTL_MS = 120_000;

export function readNavCache(maxAgeMs: number = NAV_CACHE_TTL_MS): GeoPoint | null {
    try {
        const raw = storageGetRaw(CACHE_KEY);
        const v = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
        if (!v || Date.now() - Number(v.at || 0) > maxAgeMs) return null;
        return toGeoPoint({ lat: v.lat, lng: v.lng, accuracy: v.accuracy });
    } catch {
        return null;
    }
}

export function writeNavCache(point: GeoPoint): void {
    try {
        const payload: any = { lat: point.lat, lng: point.lng, at: Date.now() };
        if (point.accuracy != null) payload.accuracy = point.accuracy;
        storageSetRaw(CACHE_KEY, JSON.stringify(payload));
    } catch {
        // 存储失败不影响本次定位
    }
}

export function clearNavCache(): void {
    try {
        storageRemove(CACHE_KEY);
    } catch {
        // 忽略
    }
}

/* ===== 链路构建与执行（纯逻辑，可单测） ===== */

/** 按固定优先级把可用探针排成降级链；缺哪级自动跳过 */
export function buildLocateSteps(providers: LocateProviders = {}, useCache = true): LocateStep[] {
    const steps: LocateStep[] = [];
    if (useCache && providers.cache) steps.push({ source: 'cache', probe: providers.cache });
    if (providers.wxJssdk) steps.push({ source: 'wx-jssdk', probe: providers.wxJssdk, coord: 'gcj02', cacheable: true });
    if (providers.browser) steps.push({ source: 'browser', probe: providers.browser, coord: 'wgs84', cacheable: true });
    if (providers.uni) steps.push({ source: 'uni', probe: providers.uni, coord: 'gcj02', cacheable: true });
    if (providers.geo) steps.push({ source: 'geo', probe: providers.geo, coord: 'gcj02', cacheable: true });
    if (providers.backend) steps.push({ source: 'backend', probe: providers.backend, coord: 'gcj02', approximate: true, anchor: true });
    if (providers.fallback) steps.push({ source: 'fallback', probe: providers.fallback, coord: 'gcj02', approximate: true, anchor: true });
    if (providers.geocode) steps.push({ source: 'geocode', probe: providers.geocode, coord: 'gcj02', approximate: true, anchor: true });
    return steps;
}

class LocateTimeoutError extends Error {}

/** 单级探针超时：超时按失败处理，继续下一级，绝不无限等待 */
function withTimeout(probe: LocateProbe, ms: number): Promise<GeoPoint | null> {
    return new Promise<GeoPoint | null>((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => {
            if (done) return;
            done = true;
            reject(new LocateTimeoutError('locate timeout'));
        }, ms);
        Promise.resolve()
            .then(probe)
            .then(value => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve(value);
            })
            .catch(err => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                reject(err);
            });
    });
}

/** 探针异常 → 失败原因（决定 UI 是提示「去设置」还是「重试」） */
export function classifyLocateError(err: unknown): LocateFailReason {
    if (err instanceof LocateTimeoutError) return 'timeout';
    if (isDeniedError(err)) return 'denied';
    const msg = String((err as any)?.errMsg ?? (err as any)?.message ?? err ?? '');
    if (/timeout|超时/i.test(msg)) return 'timeout';
    return 'error';
}

/**
 * 执行降级链：逐级尝试，第一个有效坐标即返回。
 *
 * 预算口径（2026-12-22 修复）：budgetMs 只约束「设备定位」级，锚点级（后端最后位置/取货点/
 * 交接点/地址反查）是本地数据、不等 GPS，**预算耗尽也必须执行**。历史 bug：微信里
 * JS-SDK(2s)+浏览器(2s) 吃光 3s 预算后，取货点兜底被跳过 → 导航起点为空。
 */
export async function runLocateChain(
    steps: LocateStep[],
    opts: { timeoutMs?: number; budgetMs?: number } = {},
): Promise<LocateResult> {
    const timeoutMs = Math.max(200, Number(opts.timeoutMs) || 4000);
    const budgetMs = Math.max(0, Number(opts.budgetMs) || 8000);
    const started = Date.now();
    const attempts: LocateAttempt[] = [];
    for (const step of steps) {
        const remain = budgetMs - (Date.now() - started);
        if (!step.anchor && remain <= 0) {
            attempts.push({ source: step.source, ok: false, reason: 'budget' });
            continue;
        }
        // 锚点级给固定上限（本地数据几乎同步返回），设备级用剩余预算
        const limit = step.anchor
            ? Math.min(timeoutMs, Math.max(300, remain))
            : Math.min(timeoutMs, remain);
        try {
            const raw = await withTimeout(step.probe, limit);
            const geo = toGeoPoint(raw);
            if (!geo) {
                attempts.push({ source: step.source, ok: false, reason: 'empty' });
                continue;
            }
            const fixed = step.coord === 'wgs84' ? wgs84ToGcj02(geo) : geo;
            const point: LocatedPoint = { ...fixed, source: step.source, approximate: !!step.approximate };
            if (step.cacheable) writeNavCache(point);
            attempts.push({ source: step.source, ok: true });
            return { point, attempts };
        } catch (err) {
            attempts.push({ source: step.source, ok: false, reason: classifyLocateError(err) });
        }
    }
    return { point: null, attempts };
}

/* ===== 平台探针（唯一的 uni/wx/navigator 调用点） ===== */

export interface UniLocationResult {
    point: GeoPoint | null;
    /** 用户拒绝授权：页面据此给 openSetting 引导，而不是无脑提示「定位失败」 */
    denied: boolean;
}

export function isDeniedError(err: any): boolean {
    const msg = String(err?.errMsg ?? err?.message ?? err ?? '');
    return /auth\s*deny|authorize|permission|denied|拒绝/i.test(msg);
}

/**
 * uni.getLocation（仅小程序/App 使用）：gcj02 + 高精度，超时/拒绝都返回 null。
 * H5 的定位统一走浏览器 geolocation（含微信内 JS-SDK 优先），不再重复调 uni 定位。
 */
export function requestUniLocation(timeoutMs = 12000): Promise<UniLocationResult> {
    if (isH5Runtime()) return Promise.resolve({ point: null, denied: false });
    const getLocation = uniApi('getLocation');
    if (!getLocation) return Promise.resolve({ point: null, denied: false });
    return new Promise<UniLocationResult>(resolve => {
        let done = false;
        const finish = (point: GeoPoint | null, denied = false) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve({ point, denied });
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        try {
            getLocation({
                type: 'gcj02',
                isHighAccuracy: true,
                highAccuracyExpireTime: Math.max(1000, timeoutMs - 2000),
                success: (res: any) => finish(toGeoPoint({
                    lat: res?.latitude,
                    lng: res?.longitude,
                    accuracy: res?.accuracy,
                })),
                fail: (err: any) => finish(null, isDeniedError(err)),
            });
        } catch (err) {
            finish(null, isDeniedError(err));
        }
    });
}

/** 浏览器 geolocation（原始 wgs84，链路里负责纠偏）：非 H5 直接返回 null；拒绝授权抛错以保留 denied 原因 */
function probeBrowserGeolocation(timeoutMs = 8000): Promise<GeoPoint | null> {
    // #ifdef H5
    const geo = (globalThis as any)?.navigator?.geolocation;
    if (!geo?.getCurrentPosition) return Promise.resolve(null);
    return new Promise<GeoPoint | null>((resolve, reject) => {
        let done = false;
        const finish = (p: GeoPoint | null) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(p);
        };
        const fail = (err: any) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            reject({ errMsg: String(err?.message || err?.errMsg || 'geolocation error') });
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        try {
            geo.getCurrentPosition(
                (pos: any) => finish(toGeoPoint({
                    lat: pos?.coords?.latitude,
                    lng: pos?.coords?.longitude,
                    accuracy: pos?.coords?.accuracy,
                })),
                fail,
                { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
            );
        } catch (err) {
            fail(err);
        }
    });
    // #endif
    // #ifndef H5
    return Promise.resolve(null);
    // #endif
}

/**
 * 默认探针：
 * - H5（含微信内 H5）：直接复用 utils/geo.ts::getCurrentPosition——与结算页「定位自动填写」同一套方案：
 *   缓存 → 微信 JS-SDK → 浏览器 geolocation → uni-h5 腾讯 IP 定位兜底。生产反馈：微信 H5 里
 *   navigator.geolocation 常被拒，只有 uni.getLocation 的 IP 兜底能稳定返回（精度差但可用）。
 * - 小程序/App：uni.getLocation（gcj02，拒绝授权时保留原因供设置引导）。
 * cache 由 locateRider 注入。
 */
function defaultProviders(): LocateProviders {
    if (isH5Runtime()) {
        return {
            geo: async () => {
                const { getCurrentPosition } = await import('../../utils/geo');
                return getCurrentPosition(false);
            },
        };
    }
    return {
        browser: () => probeBrowserGeolocation(),
        uni: async () => (await requestUniLocation()).point,
    };
}

export interface LocateOptions {
    providers?: LocateProviders;
    /** 单级超时（毫秒），默认 2500 */
    timeoutMs?: number;
    /** 整条链路总预算（毫秒），默认 4000 */
    budgetMs?: number;
    /** 是否允许使用本机缓存，默认允许 */
    useCache?: boolean;
    cacheMaxAgeMs?: number;
}

/** 骑手定位入口：按五级兜底取当前位置；全部失败返回 point=null（调用方复制地址） */
export async function locateRider(opts: LocateOptions = {}): Promise<LocateResult> {
    const providers: LocateProviders = { ...defaultProviders(), ...(opts.providers ?? {}) };
    if (!providers.cache) providers.cache = () => readNavCache(opts.cacheMaxAgeMs);
    return runLocateChain(buildLocateSteps(providers, opts.useCache !== false), {
        timeoutMs: opts.timeoutMs,
        budgetMs: opts.budgetMs,
    });
}

/**
 * 定位预热：骑手进入任务页/大厅就后台跑一次（微信 JS-SDK 初始化 + 取点 + 写缓存）。
 * 点导航时直接命中缓存（0 等待）；微信里 JS-SDK 初始化通常 4~8s，必须提前做，
 * 否则用户点导航时才初始化、会被导航入口的短预算掐断（手机无起点的历史根因）。
 */
export function primeLocation(opts: { timeoutMs?: number; budgetMs?: number } = {}): void {
    void (async () => {
        const h5 = isH5Runtime();
        try {
            await locateRider({
                // H5 复用 getCurrentPosition（微信 JS-SDK 5s + 浏览器/IP 兜底），给足时间预热缓存
                timeoutMs: opts.timeoutMs ?? (h5 ? 12000 : 6000),
                budgetMs: opts.budgetMs ?? (h5 ? 14000 : 12000),
            });
        } catch {
            // 预热失败静默：真正导航时会再走一遍兜底
        }
    })();
}

/** 定位权限被拒时的设置引导（小程序跳系统设置页；H5 无此 API，用浏览器确认框仅提示） */
export function promptLocationSetting(labels: {
    title: string;
    content: string;
    confirm: string;
    cancel: string;
}): void {
    const showModal = uniApi('showModal');
    if (showModal) {
        showModal({
            title: labels.title,
            content: labels.content,
            confirmText: labels.confirm,
            cancelText: labels.cancel,
            success: (res: any) => {
                if (res?.confirm) {
                    const openSetting = uniApi('openSetting');
                    if (openSetting) openSetting({});
                }
            },
        });
        return;
    }
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        try {
            window.confirm(`${labels.title}\n\n${labels.content}`);
        } catch {
            // 忽略
        }
    }
}

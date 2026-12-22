// #ifdef H5
declare const wx: any;

let wxLoadPromise: Promise<void> | null = null;
let wxReadyPromise: Promise<void> | null = null;

/** Dynamically load WeChat JS-SDK script */
function loadWechatJS(): Promise<void> {
    if (wxLoadPromise) return wxLoadPromise;
    wxLoadPromise = new Promise((resolve, reject) => {
        if (typeof window === 'undefined') { resolve(); return; }
        if (typeof wx !== 'undefined') { resolve(); return; }
        const script = document.createElement('script');
        script.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js';
        script.onload = () => resolve();
        script.onerror = () => {
            // 失败不缓存：网络恢复/下次导航重试
            wxLoadPromise = null;
            try { script.remove(); } catch { /* 忽略 */ }
            reject(new Error('Failed to load WeChat JS-SDK'));
        };
        document.head.appendChild(script);
    });
    return wxLoadPromise;
}

/** Check if current browser is WeChat */
export function isWechatBrowser(): boolean {
    try { return /MicroMessenger/i.test(navigator.userAgent); } catch { return false; }
}

/**
 * 同源签名端点：vendure wechat-auth-plugin 提供的公开只读接口，
 * GET /wechat-auth/jssdk-signature?url=，返回 { appId, timestamp, nonceStr, signature }。
 * 与 GraphQL 保持同一套环境变量：生产 VITE_API_URL 留空 = 同源。
 */
function signatureEndpoint(url: string): string {
    let base = '';
    try { base = (import.meta as any).env?.VITE_API_URL || ''; } catch { base = ''; }
    return `${base}/wechat-auth/jssdk-signature?url=${encodeURIComponent(url)}`;
}

/**
 * 直接问同源后端要签名（首选通路）。
 * 之前只走渠道上的 zhao-sso provider，而生产渠道没有该 provider，
 * 导致签名永远拿不到、微信内 getLocation 恒失败（2026-12 排查结论）。
 */
async function fetchSameOriginSignature(url: string): Promise<{ appId?: string; timestamp?: number; nonceStr?: string; signature?: string } | null> {
    try {
        const res = await fetch(signatureEndpoint(url), { method: 'GET', headers: { Accept: 'application/json' } });
        if (!res.ok) {
            console.warn('[wechat] same-origin signature http', res.status);
            return null;
        }
        const data = await res.json();
        if (!data?.signature) {
            console.warn('[wechat] same-origin signature empty:', data);
            return null;
        }
        return data;
    } catch (e) {
        console.warn('[wechat] same-origin signature failed:', e);
        return null;
    }
}

/** 取 JS-SDK 签名：同源后端优先，渠道 zhao-sso provider 作为兜底（历史通道） */
async function fetchJssdkSignature(url: string): Promise<{ appId?: string; timestamp?: number; nonceStr?: string; signature?: string } | null> {
    const direct = await fetchSameOriginSignature(url);
    if (direct) return direct;

    const { useTenantStore } = await import('../stores/tenant');
    let tenant = useTenantStore();
    let provider = tenant.ssoProviders.find((p) => p.protocol === 'zhao-sso');
    // ssoProviders 通常仅在登录页加载；直接在分享页签名时懒加载一次后重试
    if (!provider) {
        try { await tenant.loadSsoProviders(); } catch { /* 忽略 */ }
        provider = tenant.ssoProviders.find((p) => p.protocol === 'zhao-sso');
    }
    if (!provider?.baseUrl) {
        console.warn('[wechat] signature: no zhao-sso provider baseUrl');
        return null;
    }
    try {
        const res = await fetch(`${provider.baseUrl}/v1/auth/jssdk-signature`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, appType: 'official_account' }),
        });
        if (!res.ok) return null;
        return await res.json();
    } catch (e) {
        console.warn('[wechat] signature fetch failed:', e);
        return null;
    }
}

/** 用签名初始化 wx.config（同源后端签名优先，zhao-sso 兜底） */
async function initWxConfig(): Promise<void> {
    const url = window.location.href.split('#')[0];
    const sig = await fetchJssdkSignature(url);
    if (!sig?.signature) {
        // 签名不可用时静默降级：抛错由 ensureWxReady 的调用方(catch)兜底
        throw new Error('jssdk signature unavailable');
    }
    wx.config({
        debug: false,
        appId: sig.appId,
        timestamp: sig.timestamp,
        nonceStr: sig.nonceStr,
        signature: sig.signature,
        jsApiList: [
            'updateAppMessageShareData',
            'updateTimelineShareData',
            'onMenuShareAppMessage',
            'onMenuShareTimeline',
            // 微信内定位：H5 的 navigator.geolocation 在微信里经常被拒/超时，优先走 JS-SDK
            'getLocation',
        ],
        openTagList: [],
    });
    return new Promise<void>((resolve, reject) => {
        wx.ready(() => resolve());
        wx.error((err: any) => reject(err));
    });
}

/**
 * Ensure wx is ready - singleton promise。
 * 失败不永久缓存：一次签名/网络抖动后允许下次调用重试（历史问题：rejected Promise 永久缓存，
 * 本页内后续所有 getWxLocation 直接返回 null）。
 */
export function ensureWxReady(): Promise<void> {
    if (!isWechatBrowser()) return Promise.resolve();
    if (wxReadyPromise) return wxReadyPromise;
    wxReadyPromise = loadWechatJS().then(() => initWxConfig()).catch(err => {
        wxReadyPromise = null;
        throw err;
    });
    return wxReadyPromise;
}

/** Reset wx ready state (e.g. after SPA navigation with URL change) */
export function resetWxReady() {
    wxReadyPromise = null;
}

export interface WxLocationResult {
    point: { lat: number; lng: number } | null;
    /** 用户/系统拒绝定位授权（可提示去设置） */
    denied: boolean;
    reason?: 'not-wechat' | 'sdk' | 'denied' | 'cancel' | 'error' | 'invalid';
}

/** 微信内定位（带失败原因，供导航链路区分授权拒绝与普通失败） */
export function getWxLocationDetailed(): Promise<WxLocationResult> {
    if (!isWechatBrowser()) return Promise.resolve({ point: null, denied: false, reason: 'not-wechat' });
    return ensureWxReady()
        .then(() => new Promise<WxLocationResult>(resolve => {
            try {
                wx.getLocation({
                    type: 'gcj02',
                    success: (res: any) => {
                        const lat = Number(res?.latitude);
                        const lng = Number(res?.longitude);
                        if (Number.isFinite(lat) && Number.isFinite(lng)) {
                            resolve({ point: { lat, lng }, denied: false });
                        } else {
                            resolve({ point: null, denied: false, reason: 'invalid' });
                        }
                    },
                    fail: (err: any) => {
                        const msg = String(err?.errMsg ?? err?.message ?? '');
                        const denied = /auth\s*deny|auth\s*denied|permission|deny/i.test(msg);
                        resolve({ point: null, denied, reason: denied ? 'denied' : 'error' });
                    },
                    cancel: () => resolve({ point: null, denied: false, reason: 'cancel' }),
                });
            } catch {
                resolve({ point: null, denied: false, reason: 'error' });
            }
        }))
        .catch(() => ({ point: null, denied: false, reason: 'sdk' as const }));
}

/**
 * 微信内获取当前定位（gcj02）。
 * 微信浏览器的 navigator.geolocation 常因权限策略失败，JS-SDK 的 getLocation 才是可靠通路；
 * 非微信环境、签名不可用、用户拒绝都返回 null，由调用方降级到浏览器定位/地图手动选点。
 */
export function getWxLocation(): Promise<{ lat: number; lng: number } | null> {
    return getWxLocationDetailed().then(res => res.point);
}
// #endif

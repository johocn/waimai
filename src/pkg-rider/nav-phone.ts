/**
 * 骑手端导航 / 拨号跨端适配（H5、微信内置浏览器、App、微信小程序、支付宝·抖音小程序）。
 *
 * 设计：纯函数只产出「导航/拨号计划」（首选动作 + 逐级降级），执行层才触碰平台 API。
 * 页面不再直接写 window.location.href / uni.makePhoneCall，避免某一端静默失败。
 * 纯函数可单测（tests/rider-nav-phone.spec.ts），执行层用 typeof 守卫在 Node 下安全空转。
 */

import { buildQqFullNavUrl } from './rider-nav';

/** 运行环境：小程序三端 + App + H5 三种宿主 */
export type NavEnv =
    | 'app'
    | 'mp-weixin'
    | 'mp-alipay'
    | 'mp-toutiao'
    | 'h5-wechat'
    | 'h5-mobile'
    | 'h5-desktop';

export interface NavPoint {
    lat: number;
    lng: number;
    name: string;
    address?: string;
}

export interface NavLabels {
    store: string;
    handover: string;
    building: string;
}

export type NavAction =
    | { kind: 'tencent-uri'; url: string }
    | { kind: 'amap-uri'; url: string }
    | { kind: 'baidu-uri'; url: string }
    | { kind: 'open-location'; point: NavPoint }
    | { kind: 'wx-open-location'; point: NavPoint }
    | { kind: 'copy'; text: string };

export interface NavPlan {
    primary: NavAction;
    fallbacks: NavAction[];
}

export type CallAction = { kind: 'call' } | { kind: 'sms' } | { kind: 'copy'; text: string } | { kind: 'unsupported' };

export interface CallPlan {
    /** 清洗后的可拨号码（虚拟号/脱敏号可能为空串，此时只有复制动作） */
    phone: string;
    actions: CallAction[];
}

const enc = encodeURIComponent;

/** 坐标合法性：null/空串/非数字一律视为缺失（Number(null)===0 会把缺失误判成 (0,0)） */
export function toPoint(input: {
    lat?: any;
    lng?: any;
    name?: string | null;
    address?: string | null;
} | null | undefined): NavPoint | null {
    if (!input) return null;
    const lat = input.lat == null || input.lat === '' ? NaN : Number(input.lat);
    const lng = input.lng == null || input.lng === '' ? NaN : Number(input.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    // (0,0) 是几内亚湾，业务坐标不可能是它；按缺失处理避免把骑手导到海里
    if (lat === 0 && lng === 0) return null;
    return {
        lat,
        lng,
        name: String(input.name ?? '').trim(),
        address: String(input.address ?? '').trim(),
    };
}

/** H5 宿主判定：微信内置浏览器 / 手机浏览器 / 桌面浏览器 */
export function detectH5Env(ua: string | null | undefined): 'h5-wechat' | 'h5-mobile' | 'h5-desktop' {
    const s = String(ua ?? '');
    if (/MicroMessenger/i.test(s)) return 'h5-wechat';
    if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(s)) return 'h5-mobile';
    return 'h5-desktop';
}

/** 运行环境探测：优先 uni 运行时信息，其次编译期平台常量，最后按 UA 兜底 */
export function detectNavEnv(): NavEnv {
    const g: any = globalThis as any;
    try {
        const info = g.uni?.getSystemInfoSync?.() ?? {};
        const platform = String(info.uniPlatform ?? '');
        if (platform === 'app') return 'app';
        if (platform === 'mp-weixin') return 'mp-weixin';
        if (platform === 'mp-alipay' || platform === 'mp-baidu') return 'mp-alipay';
        if (platform === 'mp-toutiao' || platform === 'mp-lark') return 'mp-toutiao';
        if (platform === 'web') return detectH5Env(typeof navigator !== 'undefined' ? navigator.userAgent : '');
    } catch {
        // 取不到系统信息（如 Node 测试环境）时继续走兜底
    }
    // 兜底：小程序全局对象存在即视为对应小程序，其余按 H5
    if (typeof g.wx !== 'undefined' && typeof g.wx?.openLocation === 'function' && !g.window) return 'mp-weixin';
    if (typeof g.my !== 'undefined' && !g.window) return 'mp-alipay';
    if (typeof g.tt !== 'undefined' && !g.window) return 'mp-toutiao';
    return typeof g.window !== 'undefined'
        ? detectH5Env(typeof navigator !== 'undefined' ? navigator.userAgent : '')
        : 'h5-desktop';
}

/** 腾讯地图 URI：有 Key 才能用（H5/微信内置浏览器最稳的驾车/骑行导航入口） */
export function buildTencentUri(point: NavPoint | null, key: string | null | undefined): string {
    if (!point || !String(key ?? '').trim()) return '';
    return `https://apis.map.qq.com/uri/v1/routeplan?type=ride&to=${enc(point.name)}`
        + `&tocoord=${point.lat},${point.lng}&referer=${enc(String(key).trim())}`;
}

/** 高德 URI（Web 端 universal link，不依赖 callnative，未装高德也能落到网页版） */
export function buildAmapUri(point: NavPoint | null, via?: NavPoint | null): string {
    if (!point) return '';
    let url = `https://uri.amap.com/navigation?to=${point.lng},${point.lat},${enc(point.name)}`
        + '&mode=ride&callnative=0&src=waimai-rider';
    if (via) url += `&via=${via.lng},${via.lat},${enc(via.name)}`;
    return url;
}

/** 百度 URI（coord_type=gcj02 与后端坐标同源，避免偏移） */
export function buildBaiduUri(point: NavPoint | null): string {
    if (!point) return '';
    const dest = enc(`latlng:${point.lat},${point.lng}|name:${point.name}`);
    return `https://api.map.baidu.com/direction?destination=${dest}&mode=riding&coord_type=gcj02&src=waimai-rider`;
}

/** 复制导航文案：名称 + 地址 + 坐标（黏贴到任意地图 App 都能定位） */
export function navCopyText(point: NavPoint | null, via?: NavPoint | null): string {
    if (!point) return '';
    const lines = [point.name, point.address, `${point.lat},${point.lng}`].filter(Boolean);
    if (via) lines.unshift(`先到：${[via.name, via.address].filter(Boolean).join(' ')}`);
    return lines.join('\n');
}

/** 单点导航计划：小程序走平台内置地图，H5 走 URI（微信内优先腾讯），桌面直接复制 */
export function planNav(
    env: NavEnv,
    point: NavPoint | null,
    opts: { key?: string | null } = {},
): NavPlan | null {
    if (!point) return null;
    const copy: NavAction = { kind: 'copy', text: navCopyText(point) };
    const tencent = buildTencentUri(point, opts.key);
    const amap: NavAction = { kind: 'amap-uri', url: buildAmapUri(point) };
    const baidu: NavAction = { kind: 'baidu-uri', url: buildBaiduUri(point) };
    switch (env) {
        case 'mp-weixin':
            // 微信小程序只能用 wx.openLocation（内置地图，底部可跳转导航 App）
            return {
                primary: { kind: 'wx-open-location', point },
                fallbacks: [{ kind: 'open-location', point }, copy],
            };
        case 'app':
            return {
                primary: { kind: 'open-location', point },
                fallbacks: [...(tencent ? [{ kind: 'tencent-uri' as const, url: tencent }] : []), amap, copy],
            };
        case 'mp-alipay':
        case 'mp-toutiao':
            return { primary: { kind: 'open-location', point }, fallbacks: [copy] };
        case 'h5-wechat':
            return tencent
                ? { primary: { kind: 'tencent-uri', url: tencent }, fallbacks: [amap, copy] }
                : { primary: amap, fallbacks: [copy] };
        case 'h5-mobile':
            return {
                primary: amap,
                fallbacks: [...(tencent ? [{ kind: 'tencent-uri' as const, url: tencent }] : []), baidu, copy],
            };
        case 'h5-desktop':
        default:
            // 桌面没有地图 App，也没有系统拨号：直接复制地址，由骑手在手机端处理
            return { primary: copy, fallbacks: [] };
    }
}

/** 全程导航点位解析：未取货把取货点作为途经点（先取后送），与 buildQqFullNavUrl 同口径 */
export function resolveFullNavPoints(nav: any, labels: NavLabels): { target: NavPoint; via: NavPoint | null } | null {
    if (!nav) return null;
    const relay = ['R1', 'R2'].includes(String(nav.fulfillmentRoute ?? ''));
    const secondLeg = nav.leg != null ? Number(nav.leg) === 2 : !!nav.isSecondLeg;
    const picked = String(nav.deliveryStatus ?? '') === 'in_progress';
    const store = toPoint({ lat: nav.storeLat, lng: nav.storeLng, name: nav.storeName || labels.store, address: nav.storeAddress });
    const handover = toPoint({
        lat: nav.handoverPointLat,
        lng: nav.handoverPointLng,
        name: nav.handoverPointName || labels.handover,
        address: nav.handoverPointAddress,
    });
    const building = toPoint({
        lat: nav.buildingLat,
        lng: nav.buildingLng,
        name: nav.buildingName || labels.building,
        address: nav.buildingDetail,
    });
    const target = relay && !secondLeg ? handover : building;
    const via = picked ? null : secondLeg ? handover : store;
    return target ? { target, via } : null;
}

/** 腾讯「全程导航」URI：沿用 rider-nav 的实现，保证与既有链接格式完全一致 */
export function buildTencentFullUri(nav: any, labels: NavLabels, key: string | null | undefined): string {
    return buildQqFullNavUrl(nav, String(key ?? '').trim(), labels);
}

/**
 * 全程导航计划：
 * - H5（微信内 / 手机浏览器）支持途经点，一次规划「取货 → 送达」；
 * - 小程序与 App 一次只能导一个终点，先导到达标点，取货点写入复制文案与提示；
 * - 桌面无地图 App，直接复制。
 */
export function planFullNav(
    env: NavEnv,
    nav: any,
    labels: NavLabels,
    key?: string | null,
): NavPlan | null {
    const resolved = resolveFullNavPoints(nav, labels);
    if (!resolved) return null;
    const { target, via } = resolved;
    const copy: NavAction = { kind: 'copy', text: navCopyText(target, via) };
    const tencent = buildTencentFullUri(nav, labels, key);
    const amapUrl = buildAmapUri(target, via);
    if (env === 'h5-wechat' || env === 'h5-mobile') {
        if (env === 'h5-wechat' && tencent) {
            return {
                primary: { kind: 'tencent-uri', url: tencent },
                fallbacks: [{ kind: 'amap-uri', url: amapUrl }, copy],
            };
        }
        return {
            primary: { kind: 'amap-uri', url: amapUrl },
            fallbacks: [...(tencent ? [{ kind: 'tencent-uri' as const, url: tencent }] : []), copy],
        };
    }
    if (env === 'h5-desktop') return { primary: copy, fallbacks: [] };
    // 小程序 / App：终点由单点计划决定，复制文案里保留途经点
    const single = planNav(env, target, { key });
    if (!single) return null;
    return { primary: single.primary, fallbacks: [...single.fallbacks, copy] };
}

/** 号码清洗：去掉空格/横线/括号，保留数字与开头的 +；虚拟号里的分机符号一并清理 */
export function normalizePhone(raw: string | null | undefined): string {
    const text = String(raw ?? '').trim();
    if (!text) return '';
    const plus = text.startsWith('+');
    const digits = text.replace(/[^\d]/g, '');
    if (!digits) return '';
    return plus ? `+${digits}` : digits;
}

/** 拨号计划：桌面只能复制；小程序/App 无短信能力；H5 手机端可短信 */
export function planCall(env: NavEnv, rawPhone: string | null | undefined): CallPlan | null {
    const phone = normalizePhone(rawPhone);
    const copy: CallAction = { kind: 'copy', text: phone };
    if (env === 'h5-desktop') return { phone, actions: [{ kind: 'unsupported' }, ...(phone ? [copy] : [])] };
    const actions: CallAction[] = [];
    if (phone) actions.push({ kind: 'call' });
    if (phone && (env === 'h5-mobile' || env === 'h5-wechat')) actions.push({ kind: 'sms' });
    if (phone) actions.push(copy);
    return { phone, actions };
}

/** 执行单个导航动作；返回 false 表示该端不支持/调用失败，调用方继续降级 */
async function runNavAction(action: NavAction): Promise<boolean> {
    const g: any = globalThis as any;
    switch (action.kind) {
        case 'open-location':
            if (typeof g.uni?.openLocation !== 'function') return false;
            return new Promise<boolean>(resolve => {
                g.uni.openLocation({
                    latitude: action.point.lat,
                    longitude: action.point.lng,
                    name: action.point.name,
                    address: action.point.address ?? '',
                    success: () => resolve(true),
                    fail: () => resolve(false),
                });
            });
        case 'wx-open-location':
            if (typeof g.wx?.openLocation !== 'function') return false;
            return new Promise<boolean>(resolve => {
                g.wx.openLocation({
                    latitude: action.point.lat,
                    longitude: action.point.lng,
                    name: action.point.name,
                    address: action.point.address ?? '',
                    success: () => resolve(true),
                    fail: () => resolve(false),
                });
            });
        case 'tencent-uri':
        case 'amap-uri':
        case 'baidu-uri': {
            // App 用 plus 打开外部浏览器/地图 App；H5 直接跳转当前页（微信内 window.open 会被拦截）
            if (typeof g.plus?.runtime?.openURL === 'function') {
                return new Promise<boolean>(resolve => {
                    g.plus.runtime.openURL(action.url, () => resolve(true), () => resolve(false));
                });
            }
            if (typeof g.window?.location !== 'undefined') {
                g.window.location.href = action.url;
                return true;
            }
            return false;
        }
        case 'copy': {
            if (typeof g.uni?.setClipboardData !== 'function') return false;
            return new Promise<boolean>(resolve => {
                g.uni.setClipboardData({
                    data: action.text,
                    success: () => resolve(true),
                    fail: () => resolve(false),
                });
            });
        }
        default:
            return false;
    }
}

/** 执行导航计划：首选失败自动降级，全部失败返回 false（调用方提示逐个导航） */
export async function executeNavPlan(plan: NavPlan | null): Promise<boolean> {
    if (!plan) return false;
    for (const action of [plan.primary, ...plan.fallbacks]) {
        try {
            if (await runNavAction(action)) return true;
        } catch {
            // 单端异常不影响后续降级
        }
    }
    return false;
}

/** 执行拨号动作（页面按用户选择调用）：call=系统拨号，sms=系统短信，copy=复制号码 */
export async function executeCallAction(action: CallAction, phone: string): Promise<boolean> {
    const g: any = globalThis as any;
    if (action.kind === 'call') {
        if (typeof g.uni?.makePhoneCall !== 'function') return false;
        return new Promise<boolean>(resolve => {
            g.uni.makePhoneCall({ phoneNumber: phone, success: () => resolve(true), fail: () => resolve(false) });
        });
    }
    if (action.kind === 'sms') {
        if (typeof g.uni?.sendSms === 'function') {
            // App 端：打开短信界面并预填号码
            return new Promise<boolean>(resolve => {
                g.uni.sendSms({
                    phoneNumber: phone,
                    success: () => resolve(true),
                    fail: () => resolve(false),
                });
            });
        }
        // H5 端：sms: 协议由系统短信 App 接管
        if (typeof g.window?.location !== 'undefined') {
            g.window.location.href = `sms:${phone}`;
            return true;
        }
        return false;
    }
    if (action.kind === 'copy') {
        return runNavAction({ kind: 'copy', text: action.text || phone });
    }
    return false;
}

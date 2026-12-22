/**
 * 导航模块 · 运行环境探测（无平台 API 依赖，可单测）。
 *
 * 导航入口与会话通过方式强相关：小程序只能用平台内置地图；H5 在微信内可用腾讯 URI，
 * 普通手机浏览器用高德 universal link，桌面浏览器只能复制地址。
 */

/** 运行环境：小程序三端 + App + H5 三种宿主 */
export type NavEnv =
    | 'app'
    | 'mp-weixin'
    | 'mp-alipay'
    | 'mp-toutiao'
    | 'h5-wechat'
    | 'h5-mobile'
    | 'h5-desktop';

/** H5 宿主判定：微信内置浏览器 / 手机浏览器 / 桌面浏览器 */
export function detectH5Env(ua: string | null | undefined): 'h5-wechat' | 'h5-mobile' | 'h5-desktop' {
    const s = String(ua ?? '');
    if (/MicroMessenger/i.test(s)) return 'h5-wechat';
    if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(s)) return 'h5-mobile';
    return 'h5-desktop';
}

/** 运行环境探测：优先 uni 运行时信息，其次全局对象特征，最后按 UA 兜底 */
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
    // 兜底：App 有 plus 运行时；小程序全局对象存在即视为对应小程序，其余按 H5
    if (g.plus?.runtime || g.plus?.os) return 'app';
    if (typeof g.wx !== 'undefined' && typeof g.wx?.openLocation === 'function' && !g.window) return 'mp-weixin';
    if (typeof g.my !== 'undefined' && !g.window) return 'mp-alipay';
    if (typeof g.swan !== 'undefined' && !g.window) return 'mp-alipay';
    if (typeof g.tt !== 'undefined' && !g.window) return 'mp-toutiao';
    return typeof g.window !== 'undefined'
        ? detectH5Env(typeof navigator !== 'undefined' ? navigator.userAgent : '')
        : 'h5-desktop';
}

/** 地图 Key：小程序无 window，必须 typeof 守卫；未配置时计划层自动降级高德/复制 */
export function getNavKey(): string {
    const g: any = globalThis as any;
    return String(g.window?.__uniConfig?.qqMapKey ?? '');
}

/** 是否 H5 宿主：只有 H5 需要显式传骑手起点（小程序/App 由内置地图自行定位） */
export function isH5Env(env: NavEnv): boolean {
    return env === 'h5-wechat' || env === 'h5-mobile' || env === 'h5-desktop';
}

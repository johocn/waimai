/**
 * 微信一次性订阅授权回跳参数解析。
 *
 * 微信回跳时把 openid / scene / reserved / action / template_id 追加到 redirect_url 上，
 * 追加位置可能在 hash 路由的 `#` 之前或之后（H5 站内是 hash 路由），
 * 因此不能只用 location.search，必须对整串 URL 扫描。
 * `back` 是本端自己带上的回跳页，用于确认后回到来源页。
 */
export interface SubscribeCallbackParams {
    reserved: string;
    openid: string;
    /** confirm / cancel，缺省按 confirm 处理 */
    action: string;
    templateId: string;
    scene?: number;
    back: string;
}

function safeDecode(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

export function parseSubscribeCallback(href: string): SubscribeCallbackParams {
    const pick = (key: string): string => {
        const m = new RegExp(`[?&]${key}=([^&#]*)`).exec(href || '');
        return m ? safeDecode(m[1]) : '';
    };
    const sceneRaw = pick('scene');
    const scene = /^\d+$/.test(sceneRaw) ? Number(sceneRaw) : undefined;
    return {
        reserved: pick('reserved'),
        openid: pick('openid'),
        action: (pick('action') || 'confirm').toLowerCase(),
        templateId: pick('template_id'),
        scene,
        back: pick('back'),
    };
}

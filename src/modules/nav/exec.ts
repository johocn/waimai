/**
 * 导航模块 · 执行层（唯一触碰平台 API 的地方）。
 *
 * 所有平台调用都做 typeof 守卫：Node 单测、未注入 SDK 的宿主下安全空转，
 * 返回 false 表示该端不支持/调用失败，由 executeNavPlan 继续降级。
 */

import type { NavAction, NavPlan } from './plan';
import { copyText, dialPhone, sendSms, uniApi } from './platform';

export type CallAction = { kind: 'call' } | { kind: 'sms' } | { kind: 'copy'; text: string } | { kind: 'unsupported' };

export interface CallPlan {
    /** 清洗后的可拨号码（虚拟号/脱敏号可能为空串，此时只有复制动作） */
    phone: string;
    actions: CallAction[];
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
export function planCall(env: string, rawPhone: string | null | undefined): CallPlan | null {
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
        case 'open-location': {
            const open = uniApi('openLocation');
            if (!open) return false;
            return new Promise<boolean>(resolve => {
                try {
                    open({
                        latitude: action.point.lat,
                        longitude: action.point.lng,
                        name: action.point.name,
                        address: action.point.address ?? '',
                        success: () => resolve(true),
                        fail: () => resolve(false),
                    });
                } catch {
                    resolve(false);
                }
            });
        }
        case 'wx-open-location':
            if (typeof g.wx?.openLocation !== 'function') return false;
            return new Promise<boolean>(resolve => {
                try {
                    g.wx.openLocation({
                        latitude: action.point.lat,
                        longitude: action.point.lng,
                        name: action.point.name,
                        address: action.point.address ?? '',
                        success: () => resolve(true),
                        fail: () => resolve(false),
                    });
                } catch {
                    resolve(false);
                }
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
        case 'copy':
            return copyText(action.text);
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
    if (action.kind === 'call') {
        return !!(await dialPhone(phone));
    }
    if (action.kind === 'sms') {
        return !!(await sendSms(phone));
    }
    if (action.kind === 'copy') {
        return copyText(action.text || phone);
    }
    return false;
}

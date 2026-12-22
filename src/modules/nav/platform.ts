/**
 * 导航模块 · 跨端平台适配（H5 / 微信内置浏览器 / 微信小程序 / 其他小程序 / App）。
 *
 * 生产踩坑（2026-12-22）：uni-app H5 的 `window.uni` 只有 navigateTo/reLaunch/redirectTo/switchTab
 * 四个跳转方法，`makePhoneCall` / `setClipboardData` / `getLocation` / `getStorageSync` 都是
 * undefined；旧代码用 `globalThis.uni` 探测这些 API，导致 H5 上拨号/复制/缓存/定位兜底全部失效。
 *
 * 本文件统一收口：
 * - H5（含微信内 H5）：直接用浏览器原生能力（localStorage / navigator.geolocation / clipboard / tel: / sms:）；
 * - 非 H5（小程序 / App）：用 uni-app 运行时（bare `uni`，带 typeof 守卫；Node 单测安全空转）。
 */

/** 是否浏览器 H5 运行时（微信内置浏览器也属于 H5，有 window/document） */
export function isH5Runtime(): boolean {
    return typeof window !== 'undefined' && typeof document !== 'undefined';
}

/**
 * 取 uni-app 运行时对象。
 * H5 构建时 `#ifndef H5` 段会被剔除，避免把不完整的 window.uni 当成完整运行时；
 * 非 H5（小程序/App）优先使用 uni-app 注入的 bare `uni`，其次退回 globalThis.uni。
 */
function getUniRuntime(): any {
    // #ifndef H5
    try {
        // @ts-ignore uni-app 运行时全局
        if (typeof uni !== 'undefined' && uni) return uni;
    } catch {
        // 忽略
    }
    // #endif
    try {
        const g: any = globalThis as any;
        return g.uni ?? null;
    } catch {
        return null;
    }
}

/** 取 uni 运行时上的方法（不存在返回 null；Node 单测/未注入 SDK 宿主安全） */
export function uniApi(name: string): any {
    const u = getUniRuntime();
    const fn = u?.[name];
    return typeof fn === 'function' ? fn.bind(u) : null;
}

/** 存储读取：H5 直接 localStorage；小程序/App 走 uni.getStorageSync（保留原始类型） */
export function storageGetRaw(key: string): any {
    if (isH5Runtime()) {
        try {
            return window.localStorage.getItem(key);
        } catch {
            return null;
        }
    }
    const get = uniApi('getStorageSync');
    if (!get) return null;
    try {
        return get(key);
    } catch {
        return null;
    }
}

/** 存储写入：H5 直接 localStorage；小程序/App 走 uni.setStorageSync */
export function storageSetRaw(key: string, value: string): void {
    if (isH5Runtime()) {
        try {
            window.localStorage.setItem(key, value);
        } catch {
            // 隐私模式/配额满：忽略
        }
        return;
    }
    const set = uniApi('setStorageSync');
    if (!set) return;
    try {
        set(key, value);
    } catch {
        // 忽略
    }
}

/** 存储删除 */
export function storageRemove(key: string): void {
    if (isH5Runtime()) {
        try {
            window.localStorage.removeItem(key);
        } catch {
            // 忽略
        }
        return;
    }
    const remove = uniApi('removeStorageSync');
    if (!remove) return;
    try {
        remove(key);
    } catch {
        // 忽略
    }
}

/** 复制文本：H5 用 Clipboard API，失败降级 execCommand；小程序/App 用 uni.setClipboardData */
export async function copyText(text: string): Promise<boolean> {
    const value = String(text ?? '');
    if (!value) return false;
    if (isH5Runtime()) {
        try {
            const clip = (navigator as any)?.clipboard;
            if (clip && typeof clip.writeText === 'function') {
                await clip.writeText(value);
                return true;
            }
        } catch {
            // 非安全上下文/权限拒绝：降级 execCommand
        }
        try {
            const ta = document.createElement('textarea');
            ta.value = value;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.top = '0';
            ta.style.left = '-9999px';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            try {
                ta.setSelectionRange(0, value.length);
            } catch {
                // 部分宿主不支持 setSelectionRange
            }
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            if (ok) return true;
        } catch {
            // 降级 uni
        }
    }
    const uniCopy = uniApi('setClipboardData');
    if (!uniCopy) return false;
    return new Promise<boolean>(resolve => {
        try {
            uniCopy({
                data: value,
                success: () => resolve(true),
                fail: () => resolve(false),
            });
        } catch {
            resolve(false);
        }
    });
}

/** 拨打电话：H5 用 tel: 协议；小程序/App 用 uni.makePhoneCall */
export function dialPhone(phone: string): Promise<boolean> | boolean {
    const value = String(phone ?? '').trim();
    if (!value) return false;
    if (isH5Runtime()) {
        try {
            window.location.href = `tel:${value}`;
            return true;
        } catch {
            return false;
        }
    }
    const call = uniApi('makePhoneCall');
    if (!call) return false;
    return new Promise<boolean>(resolve => {
        try {
            call({
                phoneNumber: value,
                success: () => resolve(true),
                fail: () => resolve(false),
            });
        } catch {
            resolve(false);
        }
    });
}

/** 发短信：H5 用 sms: 协议；App 用 uni.sendSms；小程序无短信 API 返回 false */
export function sendSms(phone: string): Promise<boolean> | boolean {
    const value = String(phone ?? '').trim();
    if (!value) return false;
    if (isH5Runtime()) {
        try {
            window.location.href = `sms:${value}`;
            return true;
        } catch {
            return false;
        }
    }
    const sms = uniApi('sendSms');
    if (!sms) return false;
    return new Promise<boolean>(resolve => {
        try {
            sms({
                phoneNumber: value,
                success: () => resolve(true),
                fail: () => resolve(false),
            });
        } catch {
            resolve(false);
        }
    });
}

/**
 * H5 版本提示：部署脚本在产物根写入 version.json（本次部署时间戳），页面切前台时比对。
 *
 * 背景：部署替换带 hash 的资源后，仍停留在旧页面的用户点路由会动态 import 已删除的旧 chunk，
 * 表现为「Failed to fetch dynamically imported module」整页报错。提示刷新可自愈，
 * 同时旧 assets 在服务器保留 7 天，给用户留出刷新窗口。
 *
 * 只在「本地已记录旧版本号且与线上不同」时提示，首次访问只记录不打扰；非 H5 直接跳过。
 */

const VERSION_KEY = 'waimai_app_version';

export async function checkAppVersion(): Promise<void> {
    // 小程序/App 没有 window 与 fetch（或 fetch 不支持 version.json 静态文件），直接跳过
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    try {
        const base = String((import.meta as any).env?.BASE_URL || '/');
        const res = await fetch(`${base}version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const version = String(data?.version ?? '');
        if (!version) return;
        let cached = '';
        try {
            cached = String(uni.getStorageSync(VERSION_KEY) || '');
        } catch {
            cached = '';
        }
        uni.setStorageSync(VERSION_KEY, version);
        if (!cached || cached === version) return;
        uni.showModal({
            title: '发现新版本',
            content: '页面内容已更新，刷新后可使用最新功能',
            confirmText: '立即刷新',
            cancelText: '稍后',
            success: (r: any) => {
                if (r.confirm) window.location.reload();
            },
        });
    } catch {
        // 版本检查失败不影响业务（离线/网关拦截/未部署 version.json 都属正常）
    }
}

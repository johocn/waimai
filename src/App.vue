<script setup lang="ts">
import { onLaunch, onShow, onHide } from '@dcloudio/uni-app';
import { useTenantStore } from './stores/tenant';
import { useAuthStore } from './stores/auth';
import { openTenantGate } from './api/client';
import { setupRouteGuard } from './composables/useAuthGuard';
import { initTheme } from './utils/theme';
import { flush, installTelemetry } from './utils/telemetry';
import { checkAppVersion } from './utils/app-version';

onLaunch(async () => {
    // P4-4 埋点/错误上报：尽早在启动阶段装好，后续导航与异常都能采到
    installTelemetry();
    // 品牌色运行时注入（一处换肤）
    // #ifdef H5
    const brand = (import.meta.env.VITE_BRAND_COLOR as string) || '#ff6600';
    document.documentElement.style.setProperty('--brand', brand);
    // #endif
    initTheme();   // 按持久化主题同步 html.dark-html 与 tabBar（任意直达页面都生效，不依赖首页挂载）
    useAuthStore().restoreSession();   // 恢复登录态（纯同步读 storage，须在页面 onShow 前）
    // #ifdef H5
    // 与主站（`/`，vshop）同源共享 auth_token/auth_userId：主站登录/退出即时同步到本应用
    if (typeof window !== 'undefined') {
        window.addEventListener('storage', (e: StorageEvent) => {
            if (e.key === 'auth_token' || e.key === 'auth_userId') {
                useAuthStore().restoreSession();
            }
        });
    }
    // #endif
    setupRouteGuard();                 // 外卖购买链路需注册登录：拦截结算/订单/售后等页面
    const tenant = useTenantStore();
    try {
        await tenant.initTenant();
    } finally {
        openTenantGate();
    }
});

// 切回前台/切回本应用时重新读一次登录态（另一端登录后本页内存态不会自动更新）
onShow(() => {
    useAuthStore().restoreSession();
    // H5：部署后仍停留在旧页面的用户会 404（旧 hash 资源已替换），比对 version.json 提示刷新
    void checkAppVersion();
});

// 切后台时把队列冲掉（H5 只在前台保活，放在 onHide 最稳）
onHide(() => {
    flush();
});
</script>
<style>
:root {
    --brand: #ff6600;
    --brand-soft: #fff3e6;
    --text: #1a1a1a;
    --text-secondary: #666666;
    --text-muted: #999999;
    --bg: #f5f5f5;
    --surface: #ffffff;
    --border: #eeeeee;
    /* 江湖模块水墨色板（亮色默认值，见 uni.scss $jh-*） */
    --jh-ink: #1f1b16;
    --jh-ink-2: #6b6257;
    --jh-paper: #f6f1e7;
    --jh-cinnabar: #b23a2e;
    --jh-gold: #c8a24a;
    --jh-gold-l: #e3c877;
    --jh-jade: #1f6f5c;
}
page { background: var(--bg, #f5f5f5); }
/* 暗色主题（utils/theme.ts 切换 html.dark-html）：页面与 overscroll 区域不露白，
   中性色令牌翻转（uni.scss 各 $ 变量经 var() 引用，全站组件自动跟随）；
   品牌橙头部/按钮保持品牌色不换肤 */
html.dark-html { background: #161618; }
html.dark-html page { background: var(--bg, #161618); }
/* 原生导航栏（uni-page-head）背景/文字为 pages.json 注入的内联样式，须 !important 覆盖；
   CSS 方案不受 setNavigationBarColor 调用时序影响（对后渲染元素同样生效） */
html.dark-html uni-page-head .uni-page-head { background-color: #161618 !important; }
html.dark-html uni-page-head .uni-page-head,
html.dark-html uni-page-head .uni-page-head * { color: #ececec !important; }
html.dark-html {
    --text: #ececec;
    --text-secondary: #b8b8bf;
    --text-muted: #9a9aa3;
    --bg: #161618;
    --surface: #202024;
    --border: #2c2c30;
    /* 暗色下江湖模块保持水墨质感：宣纸转墨底，描金提亮 */
    --jh-ink: #ece7dc;
    --jh-ink-2: #a99e8d;
    --jh-paper: #1c1a17;
    --jh-cinnabar: #d0574a;
    --jh-gold: #d9b45c;
    --jh-gold-l: #f0d896;
    --jh-jade: #35a189;
}
</style>

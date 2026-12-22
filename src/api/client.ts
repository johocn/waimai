import { GraphQLClient } from 'graphql-request';
import { useTenantStore } from '../stores/tenant';
import { useAuthStore } from '../stores/auth';

// 生产 VITE_API_URL 留空 = 同源 /shop-api（部署在同源反代下）；dev 由 .env.development 提供完整 origin
// 注意：graphql-request v7 内部 new URL(url) 要求绝对地址，相对路径会抛 Invalid URL ——
// H5 下用动态 origin 兜底（勿硬编码域名），非 H5 保持相对路径由各端网络层自行解析。
let API_URL = (import.meta.env?.VITE_API_URL || '') + '/shop-api';
// #ifdef H5
if (!/^https?:\/\//.test(API_URL)) {
    API_URL = window.location.origin + API_URL;
}
// #endif
const SESSION_TOKEN_KEY = 'vendure_session_token';
const AUTH_TOKEN_HEADER = 'vendure-auth-token';

/** 闸门兜底时长：initTenant 异常/网络卡死时，最多挂起这么久就放行，避免页面永久骨架屏 */
const TENANT_GATE_TIMEOUT_MS = 8000;

export function getSessionToken(): string {
    return uni.getStorageSync(SESSION_TOKEN_KEY) || '';
}

export function setSessionToken(token: string) {
    if (token) {
        uni.setStorageSync(SESSION_TOKEN_KEY, token);
    } else {
        uni.removeStorageSync(SESSION_TOKEN_KEY);
    }
}

// Capture session token from vendure-auth-token response header
const customFetch: typeof fetch = (input, init) => {
    return fetch(input, init).then((response) => {
        const token = response.headers.get(AUTH_TOKEN_HEADER);
        if (token) {
            setSessionToken(token);
        }
        return response;
    });
};

let clientInstance: GraphQLClient | null = null;
const inFlight = new Map<string, Promise<any>>();

/** Shop API 端点（上传等非 graphql-request 通道复用，避免各处重复拼接） */
export function getShopApiUrl(): string {
    return API_URL;
}

/** 当前租户 + 会话的请求头（graphql-request 与 uni.uploadFile 共用） */
export function getShopApiHeaders(): Record<string, string> {
    const tenantStore = useTenantStore();
    const authStore = useAuthStore();
    const headers: Record<string, string> = {
        // 渠道 token 为空时 Vendure 会静默落到 default channel，按 default 价计价（串单事故根因）。
        // 兜底：用本地缓存的最近一次有效 token，宁可带旧 token 也不能带空。
        'vendure-token': tenantStore.token || getCachedChannelToken(),
    };
    if (authStore.token) {
        headers['Authorization'] = 'Bearer ' + authStore.token;
    } else {
        const sessionToken = getSessionToken();
        if (sessionToken) {
            headers['Authorization'] = 'Bearer ' + sessionToken;
        }
    }
    return headers;
}

const CHANNEL_TOKEN_KEY = 'vendure_channel_token';

/**
 * 是否为可用的店铺渠道 token。
 * 站点默认渠道（VITE_CHANNEL_TOKEN，如 lindabang 的默认渠道 token）不是外卖店铺：
 * 用它查询 activeOrder 会取到默认渠道的残留购物车并按默认渠道价（如 25 元）计价，
 * 因此进店/结算/续付链路必须校验，缺 token 时不能回退到默认渠道。
 */
export function isShopChannelToken(token: string): boolean {
    const t = String(token || '').trim();
    if (!t) return false;
    const siteDefault = String((import.meta.env?.VITE_CHANNEL_TOKEN as string) || '').trim();
    return !siteDefault || t !== siteDefault;
}

/** 缓存最近一次有效渠道 token（initTenant 解析成功后写入） */
export function setCachedChannelToken(token: string): void {
    if (!token) return;
    try { uni.setStorageSync(CHANNEL_TOKEN_KEY, token); } catch { /* 忽略 */ }
}

function getCachedChannelToken(): string {
    try { return String(uni.getStorageSync(CHANNEL_TOKEN_KEY) || ''); } catch { return ''; }
}

// ─────────────────────────────────────────────────────────────
// 租户就绪闸门
//
// 背景：App.vue 的 onLaunch 是 async，而 uni-app 不会等 onLaunch 结束才挂载页面。
// 入口页 onMounted 取数时 tenantStore.token 仍为 ''，而 Vendure 收到空 vendure-token
// 会静默落到默认渠道 —— 于是每个租户都看到了默认渠道的全部商品。
//
// 约定：闸门 = 「渠道 token 已就绪」，与 tenantReady（整体初始化完成）解耦，
// 这样 restoreSession() 走闸门时不会与「tenantReady 在 restoreSession 之后才置位」互等。
// ─────────────────────────────────────────────────────────────

let gateOpen = false;
const gateWaiters: Array<() => void> = [];

/** 由 App.onLaunch 在 initTenant() 完成后调用；只开一次，可重复调用 */
export function openTenantGate() {
    if (gateOpen) return;
    gateOpen = true;
    gateWaiters.splice(0).forEach((fire) => fire());
}

/** 业务请求闸门：token 未就绪时挂起，≤8s 兜底放行（避免骨架屏永久卡死） */
export function waitTenantGate(): Promise<void> {
    if (gateOpen) return Promise.resolve();
    return new Promise<void>((resolve) => {
        let done = false;
        const fire = () => {
            if (done) return;
            done = true;
            const i = gateWaiters.indexOf(fire);
            if (i >= 0) gateWaiters.splice(i, 1);
            resolve();
        };
        gateWaiters.push(fire);
        setTimeout(fire, TENANT_GATE_TIMEOUT_MS);
    });
}

// 引导查询旁路：initTenant 内部解析渠道时必须免闸门，否则与闸门互等死锁。
//
// ⚠️ 这里**不能**用「全局 bypass 开关 / 深度计数」实现：入口页恰好是在 initTenant
// 进行期间挂载的，任何以「时间窗口」为界的旁路都会把入口页的请求一并放过去。
// 改为按**请求来源**区分 —— 引导查询走独立的免闸门 client 实例。
let bootstrapInstance: GraphQLClient | null = null;

export interface ShopGraphQLClient {
    request<T = any>(query: any, variables?: any, ...rest: any[]): Promise<T>;
    setHeaders(headers: Record<string, string>): void;
}

function createInnerClient(): GraphQLClient {
    return new GraphQLClient(API_URL, {
        fetch: customFetch as any,
        headers: {},
    });
}

/**
 * 带闸门的 client 包装。
 *
 * 闸门必须卡在「取 headers 之前」：getGraphQLClient() 是同步的，页面在 onMounted 里
 * 同步取 client、同步发起 request；graphql-request 的 headers 是 setHeaders() 那一刻
 * 被快照的 —— 若把闸门放到 customFetch 里，headers 早已是空 token，闸门形同虚设。
 */
class ShopClient implements ShopGraphQLClient {
    constructor(private inner: GraphQLClient, private gated: boolean) {}

    async request<T = any>(query: any, variables?: any, ...rest: any[]): Promise<T> {
        if (this.gated) await waitTenantGate();
        this.inner.setHeaders(getShopApiHeaders());
        return (this.inner.request as any)(query, variables, ...rest);
    }

    setHeaders(headers: Record<string, string>) {
        this.inner.setHeaders(headers);
    }
}

/** 业务请求入口：租户 token 未就绪前一律挂起 */
export function getGraphQLClient(): ShopGraphQLClient {
    if (!clientInstance) clientInstance = createInnerClient();
    return new ShopClient(clientInstance, true);
}

/** 引导查询入口（免闸门）：仅限解析渠道本身，见上方说明 */
export function getBootstrapClient(): ShopGraphQLClient {
    if (!bootstrapInstance) bootstrapInstance = createInnerClient();
    return new ShopClient(bootstrapInstance, false);
}

/**
 * 指定渠道的 GraphQLClient（跨渠道操作用）。
 * 待付款订单续付：订单可能挂在店铺渠道下，setActiveOrder / addPaymentToOrder 必须在订单所属渠道执行，
 * 不能依赖 tenantStore.token（订单列表/详情可能已在默认渠道）。
 */
export function getChannelClient(channelToken: string): GraphQLClient {
    const authStore = useAuthStore();
    const headers: Record<string, string> = { 'vendure-token': channelToken || '' };
    const bearer = authStore.token || getSessionToken();
    if (bearer) headers['Authorization'] = 'Bearer ' + bearer;
    return new GraphQLClient(API_URL, { fetch: customFetch as any, headers });
}

/** Deduplicate identical in-flight requests */
export function deduped<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (inFlight.has(key)) return inFlight.get(key) as Promise<T>;
    const promise = fn().finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
}

/** Reset client (e.g. after tenant switch) */
export function resetClient() {
    clientInstance = null;
    bootstrapInstance = null;
}

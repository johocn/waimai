import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getAuthMethods, getSsoProviders } from '../api/queries/channel';
import { setCachedChannelToken } from '../api/client';

/**
 * waimai 精简版 tenant store（对比 vshop：去掉模板库/shopContent/五级合并，waimai 用不到）。
 * 渠道语义：站点本身挂在默认渠道；channel = 餐饮店铺（waimaiStoreList 返回 channelToken）。
 * 进店铺 = switchTenant(channelToken) 切 vendure 渠道，activeOrder 随 session+渠道隔离 = 每店独立购物车。
 */
export const useTenantStore = defineStore('tenant', () => {
    const token = ref('');
    const tenantCode = ref('default');
    const tenantReady = ref(false);
    const authMethods = ref<string[]>(['native']);
    const wechatAppId = ref('');
    const ssoProviders = ref<any[]>([]);

    function resolveTenantFromUrl(): string | null {
        // #ifdef H5
        try {
            const params = new URLSearchParams(window.location.search);
            return params.get('tenant');
        } catch {}
        // #endif
        return null;
    }

    /** 本站自己的渠道 token 存储键；不能复用 tenant_code（同源其他站点应用往里写的是渠道 code） */
    const TOKEN_STORAGE_KEY = 'waimai_tenant_token';

    /** 渠道 code（如 __default_channel__ / default / t21）不是 token，不能放进 vendure-token 请求头 */
    function isUsableChannelToken(v: string): boolean {
        return !!v && v !== 'default' && !v.includes('__');
    }

    async function initTenant() {
        // 租户来源优先级：?tenant= > 本站存储 > VITE_CHANNEL_TOKEN env 兜底。
        // 注意：同源下的 vshop/youshop 会往 tenant_code 写「渠道 code」，若误当 token 用，
        // 所有请求都会报 CHANNEL_NOT_FOUND（表现为登录失败），故只读本站命名空间键。
        const fromUrl = resolveTenantFromUrl();
        const stored = fromUrl ? null : (uni.getStorageSync(TOKEN_STORAGE_KEY) as string) || null;
        const envToken = (import.meta.env.VITE_CHANNEL_TOKEN as string) || '';
        const candidate = fromUrl || stored || envToken;
        const code = isUsableChannelToken(candidate)
            ? candidate
            : (isUsableChannelToken(envToken) ? envToken : 'default');
        tenantCode.value = code;
        token.value = code === 'default' ? '' : code;
        // 缓存有效渠道 token：闸门兜底放行时 tenantStore.token 可能仍为空，
        // getShopApiHeaders() 会回退到这个缓存，避免空 token 落到 default channel 按错价计价。
        if (token.value) setCachedChannelToken(token.value);
        tenantReady.value = true;
    }

    /** 进店铺：直接把渠道 token 写入请求头（menu 页传 waimaiStoreList 的 channelToken） */
    async function switchTenant(channelToken: string) {
        if (!channelToken) return false;
        token.value = channelToken;
        tenantCode.value = channelToken;
        // 记录最近进入的店铺渠道：地址页等「离开店铺后打开」的页面用它取店铺校园数据（不参与全局 token 兜底）
        try { uni.setStorageSync('waimai_last_store_token', channelToken); } catch { /* 忽略存储异常 */ }
        return true;
    }

    /** 离开店铺（menu onUnload 调用）：回到站点默认渠道，orders/profile 聚合不受店铺 token 影响 */
    async function backToDefault() {
        const code = (import.meta.env.VITE_CHANNEL_TOKEN as string) || 'default';
        tenantCode.value = code;
        token.value = code === 'default' ? '' : code;
    }

    async function loadAuthMethods() {
        try {
            const res: any = await getAuthMethods();
            const data = res?.authMethods || {};
            authMethods.value = data.methods || ['native'];
            wechatAppId.value = data.wechatAppId || '';
        } catch (e) {
            authMethods.value = ['native'];
            wechatAppId.value = '';
        }
    }

    async function loadSsoProviders() {
        try {
            const res: any = await getSsoProviders();
            ssoProviders.value = res?.ssoProviders || [];
        } catch (e) {
            ssoProviders.value = [];
        }
    }

    return {
        token, tenantCode, tenantReady, authMethods, wechatAppId, ssoProviders,
        initTenant, switchTenant, backToDefault, loadAuthMethods, loadSsoProviders,
    };
});

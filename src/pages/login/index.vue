<template>
  <view class="login-page">
    <view class="login-page__logo">
      <text class="login-logo-icon">🍜</text>
      <text class="login-logo-text">{{ $t('login.brand') }}</text>
    </view>
    <view class="login-page__form" v-if="mode === 'phone'">
      <input class="login-page__input" v-model="phone" type="number" :placeholder="$t('login.phonePh')" />
      <view class="login-page__code-row">
        <input class="login-page__input" v-model="code" type="number" :placeholder="$t('login.codePh')" />
        <button class="login-page__code-btn" :disabled="countdown > 0" @click="sendCode">
          {{ countdown > 0 ? countdown + 's' : $t('login.sendCode') }}
        </button>
      </view>
      <button class="login-page__submit" :disabled="!phone || !code" @click="loginWithPhone">{{ $t('login.login') }}</button>
    </view>
    <view class="login-page__form" v-if="mode === 'local'">
      <input class="login-page__input" v-model="username" type="text" :placeholder="$t('login.userPh')" />
      <input class="login-page__input" v-model="password" type="password" :placeholder="$t('login.passPh')" />
      <button class="login-page__submit" :disabled="!username || !password" @click="loginWithLocal">{{ $t('login.login') }}</button>
    </view>
    <view class="login-page__actions" v-if="mode === 'select'">
      <!-- #ifdef MP-WEIXIN -->
      <button class="login-btn login-btn--wechat" v-if="authMethods.includes('wechat')" @click="loginWithWechat">{{ $t('login.wechatQuick') }}</button>
      <!-- #endif -->
      <!-- #ifdef H5 -->
      <button class="login-btn login-btn--wechat" v-if="authMethods.includes('wechat') && isWechatBrowser && wechatAppId" @click="loginWithWechatH5('snsapi_userinfo')">{{ $t('login.wechat') }}</button>
      <!-- #endif -->
      <!-- #ifdef H5 || MP-ALIPAY -->
      <button class="login-btn login-btn--alipay" v-if="authMethods.includes('alipay')" @click="loginWithAlipayH5">{{ $t('login.alipay') }}</button>
      <!-- #endif -->
      <!-- #ifdef H5 || MP-TOUTIAO -->
      <button class="login-btn login-btn--douyin" v-if="authMethods.includes('douyin')" @click="loginWithDouyinH5">{{ $t('login.douyin') }}</button>
      <!-- #endif -->
      <!-- #ifdef H5 -->
      <button
        v-for="p in ssoProviders"
        :key="p.providerKey"
        class="login-btn login-btn--sso"
        @click="loginWithSso(p)"
      >{{ p.name }} {{ $t('login.login') }}</button>
      <!-- #endif -->
      <button class="login-btn login-btn--phone" v-if="authMethods.includes('phone')" @click="mode = 'phone'">{{ $t('login.phoneLogin') }}</button>
      <button class="login-btn login-btn--local" v-if="authMethods.includes('native')" @click="mode = 'local'">{{ $t('login.localLogin') }}</button>
    </view>
    <view class="login-page__agreement">
      <text class="agreement-text">{{ $t('login.agreePrefix') }}</text>
      <text class="agreement-link">{{ $t('login.terms') }}</text>
      <text class="agreement-text">{{ $t('login.and') }}</text>
      <text class="agreement-link">{{ $t('login.privacy') }}</text>
    </view>
    <text class="login-page__guest" @click="goGuestOrder">{{ $t('guestOrder.loginLink') }}</text>
  </view>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { useAuthStore } from '../../stores/auth';
import { useTenantStore } from '../../stores/tenant';
import { useUIStore } from '../../stores/ui';
import { useLocaleStore } from '../../stores/locale';
import { sendPhoneVerificationCode, authenticateWithPhone, authenticateWithWechat, authenticateWithAlipay, authenticateWithDouyin, login, ssoLogin, authenticateSsoWithToken } from '../../api/mutations/auth';
import { getGraphQLClient } from '../../api/client';
import { detectPlatform } from '../../utils/detect-env';

const authStore = useAuthStore();
const tenantStore = useTenantStore();
const ui = useUIStore();
const locale = useLocaleStore();
const mode = ref<'select' | 'phone' | 'local'>('select');
const phone = ref('');
const code = ref('');
const username = ref('');
const password = ref('');
const countdown = ref(0);
const redirectUrl = ref('');
const lastWechatAuthFailed = ref(false);

const wechatAppId = computed(() => tenantStore.wechatAppId || import.meta.env.VITE_WECHAT_APP_ID || '');
const alipayAppId = import.meta.env.VITE_ALIPAY_APP_ID || '';
const douyinAppId = import.meta.env.VITE_DOUYIN_APP_ID || '';

const authMethods = computed<string[]>(() => tenantStore.authMethods);
const ssoProviders = computed(() => tenantStore.ssoProviders);

const isWechatBrowser = computed(() => {
    // #ifdef H5
    try { return /MicroMessenger/i.test(navigator.userAgent); } catch (e) { return false; }
    // #endif
    return false;
});

function isSafeRedirect(path: string): boolean {
    if (!path.startsWith('/')) return false;
    if (path.startsWith('//')) return false;
    if (path.includes('://')) return false;
    if (path.startsWith('/pages/admin/')) return false;
    return true;
}

onLoad((query: any) => {
    if (query?.redirect) {
        const redirect = decodeURIComponent(query.redirect);
        if (isSafeRedirect(redirect)) {
            redirectUrl.value = redirect;
            // 微信/支付宝/抖音/SSO 跳转后回到登录页会丢失 query.redirect，先落 sessionStorage 保住回跳目标
            try { sessionStorage.setItem('login_redirect', redirect); } catch { /* 忽略 */ }
        }
    } else {
        // OAuth 回调回来：恢复之前保存的回跳地址（含店铺 token，避免结算页落默认渠道）
        try {
            const saved = sessionStorage.getItem('login_redirect') || '';
            if (saved && isSafeRedirect(saved)) redirectUrl.value = saved;
        } catch { /* 忽略 */ }
    }
});

onMounted(async () => {
    // #ifdef H5
    await tenantStore.loadAuthMethods();
    await tenantStore.loadSsoProviders();

    // 处理 SSO 回调（靠 sessionStorage 的 sso_provider 标识，与现有 OAuth 回调区分）
    const ssoHandled = await handleSsoCallback();
    if (ssoHandled) return;

    const url = new URL(window.location.href);
    const oauthCode = url.searchParams.get('code');
    const oauthState = url.searchParams.get('state');

    if (oauthCode && oauthState) {
        if (oauthState === 'wechat_base' || oauthState === 'wechat_userinfo') {
            handleWechatH5Callback(oauthCode);
            // Clean up URL params
            window.history.replaceState({}, '', window.location.pathname);
            return;
        }
    }

    // 处理支付宝回调
    const alipayAuthCode = url.searchParams.get('alipay_auth_code');
    if (alipayAuthCode) {
        window.history.replaceState({}, '', window.location.pathname);
        handleAlipayH5Callback(alipayAuthCode);
        return;
    }

    // 处理抖音回调
    const douyinCode = url.searchParams.get('douyin_code');
    if (douyinCode) {
        window.history.replaceState({}, '', window.location.pathname);
        handleDouyinH5Callback(douyinCode);
        return;
    }

    // SSO 自动跳转（所有环境）：未登录且存在 SSO 提供商时，自动跳 h.joho.cn 统一登录页
    if (!authStore.token && ssoProviders.value.length && !sessionStorage.getItem('sso_auto_jumped')) {
        sessionStorage.setItem('sso_auto_jumped', '1');
        loginWithSso(ssoProviders.value[0]);
        return;
    }

    // 环境侦测：自动触发对应三方登录（受 authMethods 控制；仅当未走 SSO 自动跳转时）
    if (!authStore.token && !lastWechatAuthFailed.value) {
        const platform = detectPlatform();
        if (platform === 'wechat' && wechatAppId.value && authMethods.value.includes('wechat')) {
            loginWithWechatH5('snsapi_base');
        } else if (platform === 'alipay' && authMethods.value.includes('alipay')) {
            loginWithAlipayH5();
        } else if (platform === 'douyin' && authMethods.value.includes('douyin')) {
            loginWithDouyinH5();
        }
    }
    // #endif
});

function persistRedirectForOAuth() {
    // #ifdef H5
    try {
        if (redirectUrl.value) sessionStorage.setItem('login_redirect', redirectUrl.value);
    } catch { /* 忽略 */ }
    // #endif
}

function navigateAfterLogin() {
    try { sessionStorage.removeItem('login_redirect'); } catch { /* 忽略 */ }
    if (redirectUrl.value) {
        // tabBar 页面只能用 switchTab，redirectTo 会失败
        const path = redirectUrl.value.split('?')[0];
        if (['/pages/home/index', '/pages/orders/index', '/pages/profile/index'].includes(path)) {
            uni.switchTab({ url: path });
        } else {
            uni.redirectTo({ url: redirectUrl.value });
        }
    } else {
        uni.switchTab({ url: '/pages/home/index' });
    }
}

function goGuestOrder() {
    uni.navigateTo({ url: '/pkg-order/pages/guest-order' });
}

async function sendCode() {
    if (!phone.value) return;
    try {
        await sendPhoneVerificationCode(phone.value);
        ui.showToast(locale.t('login.codeSent'), 'success');
        countdown.value = 60;
        const timer = setInterval(() => { countdown.value--; if (countdown.value <= 0) clearInterval(timer); }, 1000);
    } catch (e: any) { ui.showToast(e.message); }
}

async function loginWithPhone() {
    if (!phone.value || !code.value) return;
    try {
        const result = await authenticateWithPhone(phone.value, code.value);
        if (result.userId) {
            authStore.setAuth(result.token, result.userId);
            if (authStore.inviteCode) { tryUpdateReferredBy(authStore.inviteCode); }
            ui.showToast(locale.t('login.loginOk'), 'success');
            navigateAfterLogin();
        }
    } catch (e: any) { ui.showToast(e.message); }
}

/** 用户名容错：去首尾空格 + 全角转半角（中文输入法常把 qi01 打成 ｑｉ０１） */
function normalizeUsername(v: string): string {
    try { return v.trim().normalize('NFKC'); } catch { return v.trim(); }
}

/** 候选账号：原值 / 小写 / 若填的是邮箱则取 @ 前的用户名（后台用户列表展示的是邮箱） */
function usernameCandidates(raw: string): string[] {
    const base = normalizeUsername(raw);
    const list = [base, base.toLowerCase()];
    if (base.includes('@')) {
        const local = base.slice(0, base.indexOf('@'));
        list.push(local, local.toLowerCase());
    }
    return [...new Set(list.filter(Boolean))];
}

/** 候选密码：原值 / 去空格 / 全角转半角（键盘输入偏差，逐级放宽） */
function passwordCandidates(raw: string): string[] {
    const list = [raw];
    const trimmed = raw.trim();
    if (trimmed !== raw) list.push(trimmed);
    try {
        const nfkc = trimmed.normalize('NFKC');
        if (nfkc !== trimmed) list.push(nfkc);
    } catch { /* 环境不支持 normalize 时忽略 */ }
    return [...new Set(list.filter(Boolean))];
}

/** Vendure 凭据错误文案（英文）统一转中文提示 */
function isCredentialError(msg?: string): boolean {
    return /credential|invalid|password|username|密码|用户名|凭据/i.test(msg || '');
}

async function loginWithLocal() {
    if (!username.value || !password.value) return;
    const users = usernameCandidates(username.value).slice(0, 3);
    const passes = passwordCandidates(password.value).slice(0, 2);
    try {
        let result: { token: string; userId: string; identifier: string } | null = null;
        let lastError: any = null;
        for (const u of users) {
            for (const p of passes) {
                try {
                    const r = await login(u, p);
                    if (r.userId) { result = r; break; }
                } catch (e: any) {
                    lastError = e;
                    // 网络/服务端故障不重试，直接抛出
                    if (!isCredentialError(e?.message)) throw e;
                }
            }
            if (result) break;
        }
        if (!result) throw lastError || new Error('login failed');
        authStore.setAuth(result.token, result.userId);
        if (authStore.inviteCode) { tryUpdateReferredBy(authStore.inviteCode); }
        ui.showToast(locale.t('login.loginOk'), 'success');
        navigateAfterLogin();
    } catch (e: any) {
        ui.showToast(isCredentialError(e?.message) ? locale.t('login.badCredentials') : (e?.message || locale.t('login.loginFail')));
    }
}

async function loginWithWechat() {
    // #ifdef MP-WEIXIN
    uni.login({
        provider: 'weixin',
        success: async (loginRes: any) => {
            try {
                const result = await authenticateWithWechat(loginRes.code, 'mini');
                if (result.userId) {
                    authStore.setAuth(result.token, result.userId);
                    navigateAfterLogin();
                }
            } catch (e: any) { ui.showToast(e.message); }
        },
        fail: (err: any) => { ui.showToast(locale.t('login.wechatFail').replace('{msg}', err.errMsg)); }
    });
    // #endif
}

function loginWithWechatH5(scope: 'snsapi_base' | 'snsapi_userinfo' = 'snsapi_base') {
    // #ifdef H5
    if (!wechatAppId.value) {
        ui.showToast(locale.t('login.wechatNotConfigured'));
        return;
    }
    persistRedirectForOAuth();
    const redirectUri = encodeURIComponent(window.location.href.split('?')[0]);
    const state = scope === 'snsapi_base' ? 'wechat_base' : 'wechat_userinfo';
    const oauthUrl = 'https://open.weixin.qq.com/connect/oauth2/authorize'
        + '?appid=' + wechatAppId.value
        + '&redirect_uri=' + redirectUri
        + '&response_type=code'
        + '&scope=' + scope
        + '&state=' + state
        + '#wechat_redirect';
    window.location.href = oauthUrl;
    // #endif
}

async function handleWechatH5Callback(oauthCode: string) {
    // #ifdef H5
    try {
        const result = await authenticateWithWechat(oauthCode, 'mp');
        if (result.userId) {
            authStore.setAuth(result.token, result.userId);
            if (authStore.inviteCode) { tryUpdateReferredBy(authStore.inviteCode); }
            ui.showToast(locale.t('login.loginOk'), 'success');
            navigateAfterLogin();
        } else {
            lastWechatAuthFailed.value = true;
            ui.showToast(locale.t('login.wechatFailRetry'), 'none');
            mode.value = 'select';
        }
    } catch (e: any) {
        lastWechatAuthFailed.value = true;
        ui.showToast(locale.t('login.wechatFail').replace('{msg}', e.message));
        mode.value = 'select';
    }
    // #endif
}

function loginWithAlipayH5() {
    // #ifdef H5
    if (!alipayAppId) {
        ui.showToast(locale.t('login.alipayNotConfigured'));
        return;
    }
    persistRedirectForOAuth();
    const redirectUri = encodeURIComponent(window.location.origin + import.meta.env.BASE_URL + '#/pages/login/index');
    window.location.href = `https://openauth.alipay.com/oauth2/publicAppAuthorize.htm?app_id=${alipayAppId}&scope=auth_user&redirect_uri=${redirectUri}`;
    // #endif
    // #ifdef MP-ALIPAY
    my.getAuthCode({
        scopes: ['auth_user'],
        success: async (res: any) => {
            try {
                const result = await authenticateWithAlipay(res.authCode, 'mini');
                if (result.userId) {
                    authStore.setAuth(result.token, result.userId);
                    navigateAfterLogin();
                }
            } catch (e: any) { ui.showToast(e.message); }
        },
        fail: () => { ui.showToast(locale.t('login.alipayFail')); }
    });
    // #endif
}

function loginWithDouyinH5() {
    // #ifdef H5
    if (!douyinAppId) {
        ui.showToast(locale.t('login.douyinNotConfigured'));
        return;
    }
    persistRedirectForOAuth();
    const redirectUri = encodeURIComponent(window.location.origin + import.meta.env.BASE_URL + '#/pages/login/index');
    window.location.href = `https://developer.toutiao.com/openapi/oauth2/auth/v2/?app_id=${douyinAppId}&response_type=code&scope=user_info&redirect_uri=${redirectUri}`;
    // #endif
    // #ifdef MP-TOUTIAO
    uni.login({
        provider: 'toutiao',
        success: async (loginRes: any) => {
            try {
                const result = await authenticateWithDouyin(loginRes.code, 'mini');
                if (result.userId) {
                    authStore.setAuth(result.token, result.userId);
                    navigateAfterLogin();
                }
            } catch (e: any) { ui.showToast(e.message); }
        },
        fail: (err: any) => { ui.showToast(locale.t('login.douyinFail').replace('{msg}', err.errMsg)); }
    });
    // #endif
}

async function handleAlipayH5Callback(authCode: string) {
    // #ifdef H5
    try {
        const result = await authenticateWithAlipay(authCode, 'h5');
        if (result.userId) {
            authStore.setAuth(result.token, result.userId);
            if (authStore.inviteCode) { tryUpdateReferredBy(authStore.inviteCode); }
            ui.showToast(locale.t('login.loginOk'), 'success');
            navigateAfterLogin();
        } else {
            ui.showToast(locale.t('login.loginFail'));
            mode.value = 'select';
        }
    } catch (e: any) { ui.showToast(e.message); mode.value = 'select'; }
    // #endif
}

async function handleDouyinH5Callback(code: string) {
    // #ifdef H5
    try {
        const result = await authenticateWithDouyin(code, 'h5');
        if (result.userId) {
            authStore.setAuth(result.token, result.userId);
            if (authStore.inviteCode) { tryUpdateReferredBy(authStore.inviteCode); }
            ui.showToast(locale.t('login.loginOk'), 'success');
            navigateAfterLogin();
        } else {
            ui.showToast(locale.t('login.loginFail'));
            mode.value = 'select';
        }
    } catch (e: any) { ui.showToast(e.message); mode.value = 'select'; }
    // #endif
}

// H5 hash 路由下，SSO 统一页回跳的 token/code 落在 hash query 而非 window.location.search
function getHashQueryParams(): Record<string, string> {
    // #ifdef H5
    try {
        const hs = window.location.hash.split('?')[1] || '';
        const params: Record<string, string> = {};
        for (const [k, v] of new URLSearchParams(hs).entries()) params[k] = v;
        return params;
    } catch { return {}; }
    // #endif
    return {};
}

function loginWithSso(provider: any) {
    // #ifdef H5
    persistRedirectForOAuth();
    let unifiedLoginUrl: string;
    let params: Record<string, string>;

    if (provider.protocol === 'zhao-sso') {
        // 统一页 token 直验流：跳 h.joho.cn 统一登录页，登录成功回跳携带 token
        const origin = new URL(provider.baseUrl).origin;
        unifiedLoginUrl = `${origin}/#/pages/sso/login`;
        params = {
            app_code: provider.clientId,
            // BASE_URL = manifest h5.router.base（/waimai/），漏拼会导致回跳 404
            return_url: window.location.origin + import.meta.env.BASE_URL + '#/pages/login/index',
        };
        if (provider.channelCode) params.channel_code = provider.channelCode;
    } else {
        // 通用 OAuth2 authorize 流（保持原逻辑，给非 zhao-sso 协议兜底）
        unifiedLoginUrl = provider.authorizeUrl;
        params = {
            client_id: provider.clientId,
            redirect_uri: window.location.origin + import.meta.env.BASE_URL + '#/pages/login/index',
            response_type: 'code',
            scope: (provider.scopes || []).join(' '),
        };
    }

    sessionStorage.setItem('sso_provider', provider.providerKey);
    const query = new URLSearchParams(params).toString();
    window.location.href = `${unifiedLoginUrl}?${query}`;
    // #endif
}

// 处理 SSO 回调：靠 sessionStorage 的 sso_provider 标识区分于现有 OAuth 回调
// 统一页 token 直验流回跳 ?token=xxx；旧 code 流保留兜底
async function handleSsoCallback(): Promise<boolean> {
    // #ifdef H5
    const urlParams = new URLSearchParams(window.location.search);
    const hashParams = getHashQueryParams();
    const token = urlParams.get('token') ?? hashParams.token ?? '';
    const code = urlParams.get('code') ?? hashParams.code ?? '';
    const providerKey = sessionStorage.getItem('sso_provider');
    const cleanUrl = () => {
        const hash = window.location.hash.split('?')[0] || '';
        return window.location.origin + window.location.pathname + hash;
    };
    if ((token || code) && providerKey) {
        try {
            const result = token
                ? await authenticateSsoWithToken(providerKey, token)
                : await ssoLogin(providerKey, code);
            if (result.userId) {
                sessionStorage.removeItem('sso_provider');
                sessionStorage.removeItem('sso_state');
                sessionStorage.removeItem('sso_auto_jumped');
                authStore.setAuth(result.token, result.userId);
                ui.showToast(locale.t('login.loginOk'), 'success');
                window.history.replaceState({}, '', cleanUrl());
                navigateAfterLogin();
                return true;
            }
        } catch (e: any) {
            sessionStorage.removeItem('sso_provider');
            sessionStorage.removeItem('sso_state');
            window.history.replaceState({}, '', cleanUrl());
            ui.showToast(locale.t('login.ssoFail').replace('{msg}', e.message));
            mode.value = 'select';
            return true;
        }
    }
    // #endif
    return false;
}

async function tryUpdateReferredBy(inviteCode: string) {
    try {
        const client = getGraphQLClient();
        const res: any = await client.request(`query {
            activeCustomer { id customFields { referredBy } }
        }`);
        if (res?.activeCustomer?.customFields?.referredBy) return;
        await client.request(`mutation UpdateCustomerReferredBy($referredBy: String!) {
            updateCustomer(input: { customFields: { referredBy: $referredBy } }) {
                ...on Customer { id }
                ...on ErrorResult { errorCode }
            }
        }`, { referredBy: inviteCode });
    } catch (e) {
        console.error('补写 referredBy 失败', e);
    }
}
</script>
<style lang="scss" scoped>
.login-page {
    min-height: 100vh; display: flex; flex-direction: column; align-items: center; padding: 120rpx 60rpx;
    &__logo { display: flex; flex-direction: column; align-items: center; margin-bottom: 100rpx; }
    &__form { width: 100%; }
    &__input { width: 100%; height: 96rpx; border-bottom: 1rpx solid $border-color; font-size: 30rpx; margin-bottom: 24rpx; }
    &__code-row { display: flex; gap: 20rpx; align-items: center; }
    &__code-btn { font-size: 24rpx; color: $brand-color; border: none; background: none; white-space: nowrap; min-width: 180rpx; }
    &__submit { width: 100%; height: 96rpx; background: $brand-color; color: #fff; font-size: 32rpx; border-radius: $radius-md; margin-top: 40rpx; border: none; &[disabled] { opacity: 0.5; } }
    &__actions { width: 100%; margin-top: 60rpx; display: flex; flex-direction: column; gap: 24rpx; }
    &__agreement { position: fixed; bottom: 40rpx; display: flex; flex-wrap: wrap; justify-content: center; }
}
.login-logo-icon { font-size: 100rpx; }
.login-logo-text { font-size: 40rpx; font-weight: bold; margin-top: 16rpx; color: $brand-color; }
.login-btn { height: 96rpx; font-size: 30rpx; border-radius: $radius-md; border: none; display: flex; align-items: center; justify-content: center;
    &--wechat { background: #07c160; color: #fff; }
    &--alipay { background: #1677ff; color: #fff; }
    &--douyin { background: #000; color: #fff; }
    &--phone { background: $surface; color: $text-color; border: 1rpx solid $border-color; }
    &--local { background: $surface; color: $text-color; border: 1rpx solid $border-color; }
    &--sso { background: $surface; color: $text-color; border: 1rpx solid $border-color; }
}
.register-link { font-size: 26rpx; color: $brand-color; text-align: center; margin-top: 20rpx; }
.agreement-text { font-size: 22rpx; color: $text-color-placeholder; }
.agreement-link { font-size: 22rpx; color: $brand-color; }
/* 免登录查单入口（固定于协议行上方） */
.login-page__guest { position: fixed; bottom: 100rpx; left: 0; right: 0; text-align: center; font-size: 24rpx; color: $brand-color; }
</style>

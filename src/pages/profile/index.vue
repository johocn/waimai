<template>
  <view class="profile-page">
    <view class="profile-page__header">
      <view class="profile-page__idrow" @click="goProfileEdit">
        <view class="profile-page__avatar">
          <image v-if="avatarUrl" :src="avatarUrl" mode="aspectFill" />
          <text v-else>{{ (customer?.firstName || $t('profile.guest'))[0] }}</text>
        </view>
        <view class="profile-page__id">
          <text class="profile-page__name">{{ displayName }} {{ customer?.lastName || '' }}</text>
          <text class="profile-page__phone">{{ customer?.phoneNumber || $t('profile.noPhone') }}</text>
        </view>
        <text class="profile-page__edit" v-if="logged">{{ $t('profile.editProfile') }}</text>
      </view>
    </view>

    <view class="profile-page__assets" v-if="logged">
      <view class="asset-item" @click="nav('/pkg-promotion/pages/my-coupons')">
        <text class="asset-item__ico">{{ $t('profile.icoCoupon') }}</text><text class="asset-item__lbl">{{ $t('profile.coupons') }}</text>
        <text class="asset-item__badge" v-if="unusedCouponCount > 0">{{ unusedCouponCount > 99 ? '99+' : unusedCouponCount }}</text>
      </view>
      <view class="asset-item" @click="nav('/pkg-promotion/pages/coupon-centre')">
        <text class="asset-item__ico">领</text><text class="asset-item__lbl">{{ $t('profile.couponCentre') }}</text>
      </view>
      <view class="asset-item" @click="nav('/pkg-user/pages/address-book')">
        <text class="asset-item__ico">{{ $t('profile.icoAddress') }}</text><text class="asset-item__lbl">{{ $t('profile.addresses') }}</text>
      </view>
      <view class="asset-item" @click="nav('/pkg-user/pages/invoice-center')">
        <text class="asset-item__ico">{{ $t('profile.icoInvoice') }}</text><text class="asset-item__lbl">{{ $t('profile.invoices') }}</text>
      </view>
      <view class="asset-item" @click="nav('/pkg-user/pages/invite')">
        <text class="asset-item__ico">{{ $t('profile.icoInvite') }}</text><text class="asset-item__lbl">{{ $t('profile.invite') }}</text>
      </view>
    </view>

    <view class="profile-page__orders" v-if="logged">
      <view class="order-shortcut" v-for="s in orderShortcuts" :key="s.label" @click="openOrderShortcut(s)">
        <view class="order-shortcut__icon">
          <text class="order-shortcut__ico">{{ $t(s.ico) }}</text>
          <text class="order-shortcut__badge" v-if="badgeCount(s) > 0">{{ badgeCount(s) > 99 ? '99+' : badgeCount(s) }}</text>
        </view>
        <text class="order-shortcut__lbl">{{ $t(s.label) }}</text>
      </view>
    </view>

    <view class="profile-page__menu">
      <view class="menu-item" v-if="logged" @click="goAllOrders"><text>{{ $t('profile.myOrders') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/member')"><text>{{ $t('profile.member') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/wallet')"><text>{{ $t('profile.wallet') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/points-mall')"><text>{{ $t('profile.pointsMall') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/invoice-center')"><text>{{ $t('profile.invoiceCenter') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/messages')">
        <view class="menu-item__lbl">
          <text>{{ $t('profile.messages') }}</text>
          <text class="menu-item__badge" v-if="messages.unreadCount > 0">{{ messages.unreadCount > 99 ? '99+' : messages.unreadCount }}</text>
        </view>
        <text class="menu-arrow">></text>
      </view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/distribution')"><text>{{ $t('profile.distribution') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/bill-pay')"><text>{{ $t('profile.billPay') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/checkin')"><text>{{ $t('profile.checkin') }}</text><text class="menu-arrow">></text></view>
      <!-- 券包入口：后端 voucher-plugin 未部署，默认隐藏（见 src/config/features.ts） -->
      <view class="menu-item" v-if="logged && FEATURE_VOUCHER" @click="nav('/pkg-user/pages/vouchers')"><text>{{ $t('profile.vouchers') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/circle')"><text>{{ $t('profile.circle') }}</text><text class="menu-arrow">></text></view>
      <!-- 订阅入口：后端 subscription-plugin 未部署，默认隐藏（见 src/config/features.ts） -->
      <view class="menu-item" v-if="logged && FEATURE_SUBSCRIPTION" @click="nav('/pkg-user/pages/subscriptions')"><text>{{ $t('profile.subscriptions') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/meal-plan')"><text>{{ $t('profile.mealPlan') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/spending')"><text>{{ $t('profile.spending') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/favorites')"><text>{{ $t('profile.favorites') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/history')"><text>{{ $t('profile.history') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-order/pages/cart')"><text>{{ $t('profile.cart') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-order/pages/my-reviews')"><text>{{ $t('profile.myReviews') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-order/pages/after-sales')">
        <view class="menu-item__lbl">
          <text>{{ $t('profile.myAfterSales') }}</text>
          <text class="menu-item__badge" v-if="afterSaleActive > 0">{{ afterSaleActive > 99 ? '99+' : afterSaleActive }}</text>
        </view>
        <text class="menu-arrow">></text>
      </view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-campus/pages/errand/list')"><text>{{ $t('profile.myErrands') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/student-verify')"><text>{{ $t('profile.studentVerify') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" @click="nav('/pkg-user/pages/taste-profile')"><text>{{ $t('profile.tasteProfile') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" v-if="logged" @click="nav('/pkg-user/pages/delivery-prefs')"><text>{{ $t('profile.deliveryPrefs') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" @click="nav('/pkg-user/pages/help')"><text>{{ $t('profile.help') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" @click="nav('/pkg-user/pages/support-tickets')"><text>{{ $t('profile.supportTickets') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" @click="nav('/pkg-user/pages/feedback')"><text>{{ $t('profile.feedback') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" @click="nav('/pkg-user/pages/about')"><text>{{ $t('profile.about') }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" @click="switchLang"><text>{{ $t('profile.language') }}</text><text class="menu-value">{{ langName }}</text><text class="menu-arrow">></text></view>
      <view class="menu-item" @click="goRiderCenter"><text>{{ $t('profile.becomeRider') }}</text><text class="menu-arrow">></text></view>
    </view>

    <button class="profile-page__logout" v-if="logged" @click="doLogout">{{ $t('profile.logout') }}</button>
    <button class="profile-page__logout" v-else @click="doLogin">{{ $t('profile.loginRegister') }}</button>
  </view>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { getActiveCustomer } from '../../api/queries/user';
import { getMyCoupons } from '../../api/queries/coupon';
import { getOrdersForChannel } from '../../api/queries/order';
import { fetchMyAfterSales } from '../../api/queries/afterSale';
import { getMyReviews } from '../../api/queries/review';
import { fetchStoreList } from '../../api/queries/waimai';
import { useAuthStore } from '../../stores/auth';
import { useCartStore } from '../../stores/cart';
import { useFavoritesStore } from '../../stores/favorites';
import { logout } from '../../api/mutations/auth';
import { fetchMyRiderProfile } from '../../api/mutations/campus';
import { useLocaleStore } from '../../stores/locale';
import { useMessagesStore } from '../../stores/messages';
import { FEATURE_SUBSCRIPTION, FEATURE_VOUCHER } from '../../config/features';

// 「我的」统一入口：主站（vshop）`/pages/profile/index` 是唯一页面，外卖侧只做跳转桥，
// 保证两个入口同一个网址、同一套功能（订单在主页聚合展示外卖 + 门店订单）。
// #ifdef H5
// 仅生产构建做跳转：本地 dev 下主站/外卖是两个不同端口，跳过去会 404
if (import.meta.env.PROD) {
    try {
        window.location.replace(window.location.origin + '/#/pages/profile/index?from=waimai');
    } catch {
        /* 跳转失败时保留原页面，避免白屏 */
    }
}
// #endif

const authStore = useAuthStore();
const cartStore = useCartStore();
const favoritesStore = useFavoritesStore();
const locale = useLocaleStore();
const messages = useMessagesStore();
const customer = ref<any>(null);
const unusedCouponCount = ref(0);
/** 处理中的售后单数（Pending/Approved/Received/Appealed），菜单红点用 */
const afterSaleActive = ref(0);

type OrderBadgeKey = 'waitPay' | 'waitReceive' | 'waitReview';
const EMPTY_ORDER_BADGES: Record<OrderBadgeKey, number> = { waitPay: 0, waitReceive: 0, waitReview: 0 };
const orderBadges = ref<Record<OrderBadgeKey, number>>({ ...EMPTY_ORDER_BADGES });

// 登录态只看显式登录（token + 客户 id）；匿名 session token 不能算已登录
const logged = computed(() => authStore.isLoggedIn);
const avatarUrl = computed(() => customer.value?.customFields?.avatarUrl || '');
// 无姓名的邮箱注册用户退回邮箱前缀，避免已登录仍显示「未登录」
const displayName = computed(() => {
    if (customer.value?.firstName) return customer.value.firstName;
    const email = String(customer.value?.emailAddress || '');
    if (email.includes('@')) return email.split('@')[0];
    return locale.t('profile.notLoggedIn');
});
const langName = computed(() => locale.locale === 'en' ? locale.t('profile.langEn') : locale.t('profile.langZh'));

const orderShortcuts: Array<{ ico: string; label: string; tab?: string; url?: string; badgeKey?: OrderBadgeKey }> = [
    { ico: 'profile.icoPay', label: 'profile.stWaitPay', tab: 'ArrangingPayment', badgeKey: 'waitPay' },
    { ico: 'profile.icoShip', label: 'profile.stWaitReceive', tab: 'PaymentAuthorized,PaymentSettled', badgeKey: 'waitReceive' },
    { ico: 'profile.icoReview', label: 'profile.stWaitReview', tab: 'Delivered', badgeKey: 'waitReview' },
    { ico: 'profile.icoRefund', label: 'profile.stRefund', url: '/pkg-order/pages/after-sales' },
];

function badgeCount(s: { badgeKey?: OrderBadgeKey }): number {
    return (s.badgeKey && orderBadges.value[s.badgeKey]) || 0;
}

onShow(async () => {
    if (!logged.value) {
        customer.value = null; unusedCouponCount.value = 0;
        orderBadges.value = { ...EMPTY_ORDER_BADGES };
        return;
    }
    // 券角标与订单角标并行拉取，均不阻塞页面渲染
    loadCouponBadge();
    loadOrderBadges();
    loadAfterSaleBadge();
    void messages.load();
    try { const res: any = await getActiveCustomer(); customer.value = res.activeCustomer; } catch (e) {}
});

async function loadCouponBadge() {
    if (!authStore.isLoggedIn) { unusedCouponCount.value = 0; return; }
    try {
        const res = await getMyCoupons('UNUSED');
        unusedCouponCount.value = (res?.myCoupons ?? []).length;
    } catch { unusedCouponCount.value = 0; }
}

/**
 * 订单角标：跨渠道聚合我的订单（会话全局、channel 按 vendure-token 隔离）。
 * 统计口径：待付款 ArrangingPayment；待送达 PaymentAuthorized/PaymentSettled（与入口 tab 一致）；
 * 待评价 Delivered 且存在未评价 orderLine（已删评价不计）。失败静默。
 */
async function loadOrderBadges() {
    if (!authStore.isLoggedIn) { orderBadges.value = { ...EMPTY_ORDER_BADGES }; return; }
    try {
        const [storesRes, reviewsRes] = await Promise.allSettled([fetchStoreList(), getMyReviews()]);
        if (storesRes.status !== 'fulfilled') {
            orderBadges.value = { ...EMPTY_ORDER_BADGES };
            return;
        }
        const tokens = Array.from(new Set(
            (storesRes.value ?? []).map((s: any) => s?.channelToken).filter(Boolean) as string[]
        ));
        const reviewsKnown = reviewsRes.status === 'fulfilled';
        const reviewedLineIds = new Set<string>();
        if (reviewsKnown) {
            for (const r of ((reviewsRes.value as any)?.myReviews ?? [])) {
                if (r?.status === 'deleted' || !r?.orderLineId) continue;
                reviewedLineIds.add(String(r.orderLineId));
            }
        }
        const orderResults = await Promise.allSettled(
            tokens.map((t) => getOrdersForChannel(t, { take: 20 }))
        );
        const seen = new Set<string>();
        let waitPay = 0, waitReceive = 0, waitReview = 0;
        for (const res of orderResults) {
            if (res.status !== 'fulfilled') continue;
            for (const o of ((res.value as any)?.myOrders?.items ?? [])) {
                if (!o?.id || seen.has(o.id)) continue;
                seen.add(o.id);
                if (o.state === 'ArrangingPayment') waitPay++;
                else if (o.state === 'PaymentAuthorized' || o.state === 'PaymentSettled') waitReceive++;
                else if (o.state === 'Delivered' && reviewsKnown) {
                    const lines = o.lines ?? [];
                    if (lines.some((l: any) => !reviewedLineIds.has(String(l.id)))) waitReview++;
                }
            }
        }
        orderBadges.value = { waitPay, waitReceive, waitReview };
    } catch {
        orderBadges.value = { ...EMPTY_ORDER_BADGES };
    }
}

/** 售后角标：处理中单量（客服页与管理页共用口径）；失败静默 */
async function loadAfterSaleBadge() {
    if (!authStore.isLoggedIn) { afterSaleActive.value = 0; return; }
    try {
        const rows = await fetchMyAfterSales();
        afterSaleActive.value = rows.filter(r => ['Pending', 'Approved', 'Received', 'Appealed'].includes(r.state)).length;
    } catch {
        afterSaleActive.value = 0;
    }
}

function nav(url: string) {
    if (!logged.value) { authStore.requireLogin(); return; }
    uni.navigateTo({ url });
}
function goProfileEdit() {
    if (!logged.value) { authStore.requireLogin(); return; }
    uni.navigateTo({ url: '/pkg-user/pages/profile-edit' });
}
function goOrdersTab(tab: string) {
    uni.setStorageSync('orders_pending_tab', tab);
    uni.switchTab({ url: '/pages/orders/index' });
}
/** 订单快捷入口：状态类进订单页对应 tab，售后类直达售后列表 */
function openOrderShortcut(s: { tab?: string; url?: string }) {
    if (s.url) { nav(s.url); return; }
    goOrdersTab(s.tab ?? '');
}
/** 我的订单：订单页是 tabBar 页，用 'ALL' 哨兵让 onShow 归一到「全部」tab 并刷新 */
function goAllOrders() {
    if (!logged.value) { authStore.requireLogin(); return; }
    uni.setStorageSync('orders_pending_tab', 'ALL');
    uni.switchTab({ url: '/pages/orders/index' });
}
async function goRiderCenter() {
    if (!logged.value) { authStore.requireLogin(); return; }
    try {
        const profile = await fetchMyRiderProfile();
        const status = profile?.riderStatus;
        uni.navigateTo({ url: status === 'APPROVED' ? '/pkg-rider/pages/rider-home' : '/pkg-rider/pages/rider-join' });
    } catch (e) { authStore.requireLogin(); }
}
async function doLogout() {
    try { await logout(); } catch (e) { /* 后端注销失败不阻断本地清理 */ }
    authStore.logout();
    // 清理用户私有缓存：购物车（含未购买暂存行）、消息、收藏/常买/常逛
    cartStore.clearCart();
    cartStore.clearPendingLines();
    messages.clear();
    favoritesStore.clearLocal();
    customer.value = null;
    unusedCouponCount.value = 0;
    orderBadges.value = { ...EMPTY_ORDER_BADGES };
    afterSaleActive.value = 0;
    uni.showToast({ title: locale.t('profile.logoutOk'), icon: 'none' });
}
function doLogin() { authStore.requireLogin(); }

// F11 i18n：语言切换（同步 uni.setLocale，导航栏/TabBar %key% 文案随动）
function switchLang() {
    const opts = [locale.t('profile.langZh'), locale.t('profile.langEn')];
    uni.showActionSheet({
        itemList: opts,
        success: (res) => {
            const next = res.tapIndex === 1 ? 'en' : 'zh-Hans';
            if (next !== locale.locale) locale.apply(next);
        }
    });
}
</script>

<style lang="scss" scoped>
.profile-page {
    min-height: 100vh; background: $bg-color; padding-bottom: 40rpx;
    &__header { background: $brand-color; color: #fff; padding: 40rpx 30rpx; }
    &__idrow { display: flex; align-items: center; gap: 24rpx; }
    &__avatar {
        width: 110rpx; height: 110rpx; border-radius: 50%; background: rgba(255,255,255,.9);
        display: flex; align-items: center; justify-content: center; overflow: hidden; flex: none;
        image { width: 100%; height: 100%; }
        text { font-size: 44rpx; color: $brand-color; font-weight: bold; }
    }
    &__id { flex: 1; min-width: 0; }
    &__name { font-size: 36rpx; font-weight: bold; display: block; }
    &__phone { font-size: 24rpx; opacity: .85; margin-top: 8rpx; display: block; }
    &__edit { font-size: 24rpx; border: 1rpx solid rgba(255,255,255,.7); border-radius: 999rpx; padding: 6rpx 20rpx; }
    &__assets {
        background: $surface; margin: 20rpx; border-radius: $radius-md; display: flex; padding: 30rpx 0;
    }
    &__orders {
        background: $surface; margin: 0 20rpx; border-radius: $radius-md; display: flex; padding: 30rpx 0;
    }
    &__menu { background: $surface; margin: 20rpx; border-radius: $radius-md; }
    &__logout {
        margin: 40rpx 20rpx; background: $surface; color: $text-color-placeholder;
        border: 1rpx solid $border-color; border-radius: $radius-md; height: 88rpx; font-size: 28rpx;
    }
}
.asset-item {
    flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 8rpx; position: relative;
    &__ico { width: 56rpx; height: 56rpx; border-radius: $radius-md; background: $brand-soft; color: $brand-color; font-size: 26rpx; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    &__lbl { max-width: 100%; font-size: 24rpx; color: $text-color; text-align: center; }
    &__badge { position: absolute; top: 8rpx; right: 8rpx; min-width: 32rpx; height: 32rpx; line-height: 32rpx; padding: 0 8rpx; border-radius: 16rpx; background: #ff4d4f; color: #fff; font-size: 20rpx; text-align: center; }
}
.order-shortcut {
    flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 8rpx; position: relative;
    &__icon { position: relative; width: 56rpx; height: 56rpx; flex: none; }
    &__ico { width: 56rpx; height: 56rpx; border-radius: $radius-md; background: $brand-soft; color: $brand-color; font-size: 26rpx; display: flex; align-items: center; justify-content: center; }
    &__badge { position: absolute; top: -12rpx; right: -22rpx; min-width: 30rpx; height: 30rpx; line-height: 30rpx; padding: 0 8rpx; box-sizing: border-box; border-radius: 15rpx; background: #ff4d4f; color: #fff; font-size: 18rpx; text-align: center; white-space: nowrap; }
    &__lbl { max-width: 100%; font-size: 24rpx; color: $text-color; text-align: center; }
}
.menu-item {
    display: flex; justify-content: space-between; align-items: center;
    padding: 30rpx; border-bottom: 1rpx solid $border-color; font-size: 28rpx;
    > text:first-child { flex: 1; }
}
.menu-value { color: $text-color-placeholder; margin-right: 12rpx; }
.menu-item__lbl { flex: 1; display: flex; align-items: center; gap: 12rpx; }
.menu-item__badge { min-width: 32rpx; height: 32rpx; line-height: 32rpx; padding: 0 8rpx; border-radius: 999rpx; background: #ff3b30; color: #fff; font-size: 20rpx; text-align: center; }
.menu-arrow { color: $text-color-placeholder; }
</style>

<template>
    <view class="rt">
        <!-- 全屏地图（版式 B）：无任何坐标时不渲染，改展示占位卡 -->
        <map
            v-if="hasMapPoint"
            id="riderMap"
            class="rt__map"
            :latitude="mapCenter.lat"
            :longitude="mapCenter.lng"
            :scale="mapScaleView"
            :markers="markers"
            :polyline="polylines"
            :show-location="false"
            :enable-scroll="true"
            :enable-zoom="true"
            @regionchange="onRegionChange"
        />
        <view v-else class="rt__placeholder">
            <text class="rt__placeholder-title">{{ $t('riderTracking.noLocation') }}</text>
            <text class="rt__placeholder-sub">{{ $t('riderTracking.noLocationHint') }}</text>
        </view>

        <!-- 顶部悬浮：返回 / 订单号 / 跟随开关 -->
        <view class="rt__top">
            <view class="rt__back" @tap="goBack"><text>‹</text></view>
            <text class="rt__code">#{{ code }}</text>
            <view class="rt__follow" :class="{ 'rt__follow--on': follow }" @tap="toggleFollow">
                {{ follow ? $t('riderTracking.follow') : $t('riderTracking.free') }}
            </view>
        </view>

        <!-- 未配置腾讯地图 Key 时明确提示，避免静默白屏 -->
        <view class="rt__banner" v-if="!hasMapKey">{{ $t('riderTracking.keyMissing') }}</view>

        <!-- 底部抽屉：收起仅留摘要行 -->
        <view class="rt__sheet" :class="{ 'rt__sheet--collapsed': collapsed }">
            <view class="rt__handle" @tap="collapsed = !collapsed"><view class="rt__bar"></view></view>

            <view class="rt__rider" v-if="rider">
                <view class="rt__avatar"><text>{{ $t('riderTracking.rider') }}</text></view>
                <view class="rt__info">
                    <text class="rt__name">{{ rider.realName }}</text>
                    <text class="rt__sub">{{ $t('riderTracking.credit').replace('{n}', String(rider.credit ?? '—')) }}</text>
                </view>
                <text class="rt__contact" @tap="callStore">{{ $t('riderTracking.contactStore') }}</text>
            </view>
            <text class="rt__matching" v-else>{{ matchingText }}</text>

            <view class="rt__eta">
                <view class="rt__eta-main">
                    <text class="rt__eta-title">{{ $t('riderTracking.etaTitle') }}</text>
                    <text class="rt__eta-value">{{ etaText }}</text>
                </view>
                <view class="rt__eta-side">
                    <text class="rt__dist" v-if="distanceText">{{ distanceText }}</text>
                    <text class="rt__updated" v-if="updatedText" :class="{ 'rt__updated--fail': failed }">
                        {{ failed ? $t('riderTracking.refreshFailed') : updatedText }}
                    </text>
                </view>
            </view>

            <view class="rt__tl" v-if="!collapsed">
                <view
                    v-for="s in steps" :key="s.key"
                    class="rt__tl-item"
                    :class="{ 'rt__tl-item--done': s.done, 'rt__tl-item--active': s.active }"
                >
                    <view class="rt__tl-dot"><text v-if="s.done || s.active">✓</text></view>
                    <text class="rt__tl-label">{{ s.label || (s.labelKey ? t(s.labelKey) : '') }}</text>
                </view>
            </view>

            <view class="rt__actions" v-if="!collapsed">
                <text v-if="urged" class="rt__urged">{{ $t('riderTracking.urged') }}</text>
                <button v-else-if="canUrge" class="rt__urge-btn" @tap="onUrge">{{ $t('riderTracking.urge') }}</button>
            </view>

            <!-- 一次性订阅：每订阅 1 次 = 微信里 1 条位置提醒，用完可再订阅 -->
            <view class="rt__sub" v-if="!collapsed && canSubscribe">
                <button class="rt__sub-btn" :disabled="subscribing" @tap="onSubscribe">
                    {{ $t('riderTracking.subBtn') }}
                </button>
                <text class="rt__sub-hint">{{ $t('riderTracking.subHint') }}</text>
            </view>
        </view>
    </view>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { getOrderByCode } from '../../api/queries/order';
import { fetchOrderRider, fetchOrderFulfillment, urgeOrder } from '../../api/mutations/campus';
import { createSubscribeAuthUrl } from '../../api/mutations/wechat-subscribe';
import { fetchStoreList } from '../../api/queries/waimai';
import { isRelayWaiting } from '../../utils/relay';
import { openFulfillmentStream } from '../../utils/fulfillment-stream';
import type { FulfillmentSnapshotDto } from '../../utils/fulfillment-stream';
import {
    appendTrackPoint,
    deriveCanUrge,
    deriveEtaView,
    deriveMapCenter,
    deriveMapScale,
    deriveSteps,
    deriveTerminal,
    formatDistance,
    updatedAgo,
} from '../../utils/rider-tracking-view';
import { useLocaleStore } from '../../stores/locale';

interface LatLng { lat: number; lng: number }
interface TrackPoint { latitude: number; longitude: number }

const locale = useLocaleStore();
const code = ref('');
const orderId = ref('');
const order = ref<any>(null);
const rider = ref<any>(null);
/** 统一履约投影（SSE / GraphQL 同口径） */
const fulfillment = ref<FulfillmentSnapshotDto | null>(null);
const lastAt = ref(0);
const failed = ref(false);
const follow = ref(true);
const collapsed = ref(false);
const now = ref(Date.now());
const track = ref<TrackPoint[]>([]);
/** 地图展示用的骑手位置：在两次上报之间做插值，避免 5~10s 一跳 */
const riderDisplay = ref<LatLng | null>(null);

let timer: ReturnType<typeof setInterval> | null = null;
let tick: ReturnType<typeof setInterval> | null = null;
let animTimer: ReturnType<typeof setInterval> | null = null;
let closeStream: (() => void) | null = null;
/** SSE 连续失败次数：达到阈值后降级轮询 */
let streamFails = 0;
/** 跟踪会话令牌：避免页面重入后旧流/旧请求回写 */
let trackingToken = 0;
let loaded = false;

// H5 下由 main.ts 从 VITE_QQMAP_KEY 注入 __uniConfig.qqMapKey；未配置则底图不可用
let mapKeyReady = true;
// #ifdef H5
mapKeyReady = !!(window as any).__uniConfig?.qqMapKey;
// #endif
const hasMapKey = ref(mapKeyReady);

const t = (k: string) => locale.t(`riderTracking.${k}`);
const cf = computed(() => order.value?.customFields ?? {});
const location = computed<LatLng | null>(() => rider.value?.location ?? null);
const destination = computed<any>(() => rider.value?.destination ?? null);
const status = computed(() => rider.value?.deliveryStatus ?? cf.value.deliveryStatus ?? '');
/** P1-5 接力中：第一段货已到校园交接点、第二段骑手尚未指派（展示「接力中」而非「匹配骑手」） */
const relayWaiting = computed(() => isRelayWaiting(cf.value, !!rider.value, !!terminal.value));
const hasMapPoint = computed(() => !!(riderDisplay.value || destination.value));

/** 无骑手时的状态文案：优先用后端统一投影，兜底原「匹配/接力」文案 */
const matchingText = computed(() => {
    const snap = fulfillment.value;
    if (snap?.statusText) return snap.statusText;
    return relayWaiting.value ? t('relaying') : t('matching');
});

const terminal = computed(() => deriveTerminal(fulfillment.value, order.value?.state, status.value, cf.value.hallStatus));

const terminalText = computed(() => {
    switch (terminal.value) {
        case 'Delivered': return t('terminalDelivered');
        case 'ExceptionPending':
        case 'ExceptionDone': return t('terminalException');
        case 'Cancelled': return t('terminalCancelled');
        default: return '';
    }
});

const mapScale = computed(() => deriveMapScale(rider.value?.distanceMeters));

// 底部抽屉遮挡高度（px）：地图中心点需上移抽屉一半，保证两点都落在可视区
const SHEET_COVER_PX = 220;

// 同时有骑手与楼栋时取中点，并把中心向南偏移（视觉上整体上移），
// H5 的 includePoints 仅按整屏 fitBounds，不考虑抽屉遮挡
const center = computed<LatLng>(() => deriveMapCenter(riderDisplay.value, destination.value, mapScale.value, SHEET_COVER_PX));

// 关闭跟随后锁定视野，避免每次轮询把用户拖动后的地图拽回
const locked = ref<{ center: LatLng; scale: number } | null>(null);
const mapCenter = computed<LatLng>(() => (locked.value ? locked.value.center : center.value));
const mapScaleView = computed(() => (locked.value ? locked.value.scale : mapScale.value));

const etaText = computed(() => {
    const view = deriveEtaView({
        snapshot: fulfillment.value,
        terminal: terminal.value,
        relayWaiting: relayWaiting.value,
        riderEtaMinutes: rider.value?.etaMinutes,
        hasRider: !!rider.value,
    });
    switch (view.kind) {
        case 'terminal': return terminalText.value || fulfillment.value?.statusText || t('matching');
        case 'overdue': return t('etaOverdue').replace('{n}', String(view.minutes));
        case 'minutes': return t('etaMinutes').replace('{n}', String(view.minutes));
        case 'soon': return t('etaSoon');
        case 'relay': return t('etaRelay');
        case 'waiting': return t('etaWaiting');
        default: return t('matching');
    }
});

const distanceText = computed(() => {
    const d = rider.value?.distanceMeters;
    return d == null ? '' : t('distance').replace('{n}', formatDistance(d));
});

const updatedText = computed(() => {
    const ago = updatedAgo(now.value, lastAt.value);
    if (!ago) return '';
    return ago.just ? t('updatedJustNow') : t('updatedSecondsAgo').replace('{n}', String(ago.seconds));
});

const urged = computed(() => !!cf.value.urged);
const canUrge = computed(() => deriveCanUrge(fulfillment.value, terminal.value, status.value));
/** 在途订单才提供微信位置提醒（每订阅 1 次 = 1 条提醒，终态后不再推送） */
const canSubscribe = computed(() => !terminal.value);
const subscribing = ref(false);

const markers = computed(() => {
    const arr: any[] = [];
    if (riderDisplay.value) {
        arr.push({
            id: 1,
            latitude: riderDisplay.value.lat,
            longitude: riderDisplay.value.lng,
            iconPath: '/static/map/rider.png',
            width: 28,
            height: 28,
            callout: {
                content: `${rider.value?.realName ?? ''} ${t('rider')}`,
                display: 'ALWAYS',
                fontSize: 12,
                borderRadius: 6,
                padding: 6,
            },
        });
    }
    if (destination.value) {
        arr.push({
            id: 2,
            latitude: destination.value.lat,
            longitude: destination.value.lng,
            iconPath: '/static/map/building.png',
            width: 26,
            height: 26,
            label: {
                content: `${destination.value.name}${cf.value.campusZone ? ` · ${cf.value.campusZone}` : ''}`,
                color: '#ffffff',
                bgColor: '#1a1a1a',
                fontSize: 11,
                padding: 4,
                borderRadius: 4,
                anchorX: 0,
                anchorY: -28,
            },
        });
    }
    return arr;
});

const polylines = computed(() => {
    const arr: any[] = [];
    if (track.value.length >= 2) {
        arr.push({ id: 1, points: track.value, color: '#FF6600', width: 6, arrowLine: false });
    }
    if (riderDisplay.value && destination.value) {
        arr.push({
            id: 2,
            points: [
                { latitude: riderDisplay.value.lat, longitude: riderDisplay.value.lng },
                { latitude: destination.value.lat, longitude: destination.value.lng },
            ],
            color: '#FF6600AA',
            width: 4,
            dottedLine: true,
            arrowLine: false,
        });
    }
    return arr;
});

const steps = computed(() => deriveSteps(fulfillment.value, status.value));

function pushTrackPoint(loc: LatLng) {
    appendTrackPoint(track.value, loc);
}

function stopRiderAnim() {
    if (animTimer) {
        clearInterval(animTimer);
        animTimer = null;
    }
}

/** 5s 线性插值到新坐标；新坐标到达时从当前显示位置继续，避免回跳 */
function animateRiderTo(target: LatLng) {
    const from = riderDisplay.value;
    if (!from) {
        riderDisplay.value = { ...target };
        return;
    }
    const dLat = target.lat - from.lat;
    const dLng = target.lng - from.lng;
    if (Math.abs(dLat) < 1e-6 && Math.abs(dLng) < 1e-6) return;
    stopRiderAnim();
    const start = Date.now();
    const dur = 5000;
    animTimer = setInterval(() => {
        const p = Math.min(1, (Date.now() - start) / dur);
        riderDisplay.value = { lat: from.lat + dLat * p, lng: from.lng + dLng * p };
        if (p >= 1) stopRiderAnim();
    }, 250);
}

function applyRider(r: any) {
    rider.value = r;
    failed.value = false;
    lastAt.value = Date.now();
    const loc = r?.location;
    if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
        pushTrackPoint(loc);
        animateRiderTo({ lat: Number(loc.lat), lng: Number(loc.lng) });
    } else {
        stopRiderAnim();
        riderDisplay.value = null;
    }
}

async function loadOrder() {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1] as any;
    code.value = page?.options?.code ?? '';
    if (!code.value) return;
    try {
        const res: any = await getOrderByCode(code.value);
        order.value = res?.orderByCode ?? null;
        orderId.value = order.value?.id ? String(order.value.id) : '';
    } catch (_e) { /* 失败保留空态，轮询重试 */ }
}

async function reloadOrder() {
    if (!code.value) return;
    try {
        const res: any = await getOrderByCode(code.value);
        if (res?.orderByCode) {
            order.value = res.orderByCode;
            orderId.value = String(order.value.id);
        }
    } catch (_e) { /* ignore */ }
}

function applySnapshot(snap: FulfillmentSnapshotDto) {
    fulfillment.value = snap;
    failed.value = false;
    lastAt.value = Date.now();
    streamFails = 0;
    rider.value = snap.rider ?? null;
    const loc = snap.rider?.location;
    if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
        pushTrackPoint(loc);
        animateRiderTo({ lat: Number(loc.lat), lng: Number(loc.lng) });
    } else {
        stopRiderAnim();
        riderDisplay.value = null;
    }
}

async function loadSnapshot(): Promise<FulfillmentSnapshotDto | null> {
    if (!orderId.value) return null;
    try {
        const snap: FulfillmentSnapshotDto = await fetchOrderFulfillment(orderId.value);
        if (snap) applySnapshot(snap);
        return snap ?? null;
    } catch (_e) {
        failed.value = true;
        return null;
    }
}

async function poll() {
    if (!orderId.value) return;
    const snap = await loadSnapshot();
    if (!snap) {
        // 投影接口异常时退回原骑手卡接口，保证地图不中断
        try {
            applyRider(await fetchOrderRider(orderId.value));
        } catch (_e) {
            failed.value = true;
        }
    }
    if (terminal.value) stopPolling();
}

function stopStream() {
    if (closeStream) {
        closeStream();
        closeStream = null;
    }
}

/** 先拉首帧快照，再按端能力选择 SSE 或 10s 轮询 */
async function startTracking() {
    stopPolling();
    stopStream();
    if (!orderId.value) return;
    const my = ++trackingToken;
    streamFails = 0;
    tick = setInterval(() => { now.value = Date.now(); }, 1000);

    const snap = await loadSnapshot();
    if (my !== trackingToken) return;
    if (snap?.flags?.isTerminal) {
        stopPolling();
        return;
    }

    closeStream = openFulfillmentStream({
        orderId: orderId.value,
        onSnapshot: (s) => {
            if (my !== trackingToken) return;
            streamFails = 0;
            applySnapshot(s);
        },
        onDone: () => { if (my === trackingToken) { stopStream(); stopPolling(); } },
        onError: (e) => {
            if (my !== trackingToken) return;
            failed.value = true;
            // 会话失效不降级，交由登录态处理
            const msg = String((e as any)?.message ?? e ?? '');
            if (msg.includes('401') || msg.includes('403')) return;
            streamFails += 1;
            if (streamFails >= 2) {
                stopStream();
                startFallbackPolling();
            }
        },
    });
    // 小程序/App 不支持流式读取：保持 10s 轮询
    if (!closeStream) startFallbackPolling();
}

/** SSE 被代理阻断/连续失败时自动降级为 10s 轮询，避免页面停在“更新失败” */
function startFallbackPolling() {
    if (!timer) timer = setInterval(poll, 10000);
}

function stopPolling() {
    if (timer) { clearInterval(timer); timer = null; }
    if (tick) { clearInterval(tick); tick = null; }
    stopRiderAnim();
}

function toggleFollow() {
    if (follow.value) {
        locked.value = { center: { ...center.value }, scale: mapScale.value };
        follow.value = false;
    } else {
        follow.value = true;
        locked.value = null;
    }
}

function onRegionChange(e: any) {
    // 用户手动拖动后退出跟随，避免每次轮询把地图拽回去
    const by = e?.detail?.causedBy ?? e?.causedBy ?? '';
    if (e?.type === 'end' && by === 'drag' && follow.value) {
        locked.value = { center: { ...center.value }, scale: mapScale.value };
        follow.value = false;
    }
}

function goBack() {
    uni.navigateBack({
        fail: () => uni.redirectTo({ url: `/pkg-order/pages/order-detail?code=${code.value}` }),
    });
}

function onUrge() {
    uni.showModal({
        title: t('urge'),
        content: locale.t('orderDetail.urgeConfirm'),
        success: async (r: any) => {
            if (!r.confirm) return;
            try {
                await urgeOrder(orderId.value);
                uni.showToast({ title: t('urged'), icon: 'success' });
                await reloadOrder();
            } catch (e: any) {
                uni.showToast({ title: e?.response?.errors?.[0]?.message || t('urgeFail'), icon: 'none' });
            }
        },
    });
}

/** 微信服务号一次性订阅授权页只能在微信内置浏览器完成 */
function inWechatBrowser(): boolean {
    // #ifdef H5
    return /micromessenger/i.test(navigator.userAgent);
    // #endif
    // #ifndef H5
    return false;
    // #endif
}

async function onSubscribe() {
    if (subscribing.value) return;
    if (!inWechatBrowser()) {
        uni.showToast({ title: t('subWechatOnly'), icon: 'none' });
        return;
    }
    subscribing.value = true;
    try {
        // #ifdef H5
        const origin = `${location.origin}${location.pathname}`;
        // back 用站内页面路径（uni.redirectTo 需要），回跳地址才带 origin
        const backUrl = `/pkg-order/pages/rider-tracking?code=${encodeURIComponent(code.value)}`;
        // 回跳到独立结果页：微信会把 openid/scene/reserved 追加在 URL 上，由结果页解析并确认
        const redirectUrl = `${origin}#/pkg-user/pages/subscribe-callback?back=${encodeURIComponent(backUrl)}`;
        const res = await createSubscribeAuthUrl({ redirectUrl, purpose: 'riderLocation' });
        if (!res?.url) throw new Error('no auth url');
        location.href = res.url;
        // #endif
    } catch (e: any) {
        const msg = e?.response?.errors?.[0]?.message || t('subFail');
        uni.showToast({ title: msg, icon: 'none' });
    } finally {
        subscribing.value = false;
    }
}

/** 拨门店电话：与订单页一致，按 channelToken 精确匹配店铺，否则回退第一家 */
async function callStore() {
    try {
        const list: any[] = await fetchStoreList();
        const token = order.value?.channelToken;
        const store = (token && list.find(s => s.channelToken === token)) || list[0];
        const phone = store?.storePhone;
        if (!phone) return uni.showToast({ title: locale.t('orderDetail.noPhone'), icon: 'none' });
        uni.makePhoneCall({ phoneNumber: phone });
    } catch {
        uni.showToast({ title: locale.t('orderDetail.phoneFail'), icon: 'none' });
    }
}

// #ifdef H5
// E2E 只读调试快照：仅 dev 构建且显式打开 __E2E__ 时暴露，生产包不生效
if (import.meta.env.DEV && (window as any).__E2E__) {
    (window as any).__trackState = () => ({
        center: mapCenter.value,
        scale: mapScaleView.value,
        markers: markers.value.length,
        polylines: polylines.value.length,
        track: track.value.length,
        follow: follow.value,
        eta: etaText.value,
        statusKey: fulfillment.value?.statusKey ?? '',
        terminal: terminal.value,
        streamOpen: !!closeStream,
    });
}
// #endif

onShow(async () => {
    if (!loaded) {
        loaded = true;
        await loadOrder();
    } else {
        await reloadOrder();
    }
    await startTracking();
});
onHide(() => {
    trackingToken += 1;
    stopStream();
    stopPolling();
});
onUnload(() => {
    trackingToken += 1;
    stopStream();
    stopPolling();
});
</script>

<style lang="scss" scoped>
.rt {
    position: relative;
    width: 100vw;
    height: 100vh;
    background: $bg-color;
}
.rt__map { position: absolute; inset: 0; width: 100%; height: 100%; }
.rt__placeholder {
    position: absolute; inset: 0; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 12rpx; background: $bg-color;
    &-title { font-size: 30rpx; color: $text-color; font-weight: bold; }
    &-sub { font-size: 24rpx; color: $text-color-placeholder; }
}
.rt__top {
    position: absolute; left: 0; right: 0;
    padding: calc(var(--status-bar-height, 0px) + 16rpx) 24rpx 0;
    display: flex; align-items: center; gap: 16rpx;
}
.rt__back {
    width: 64rpx; height: 64rpx; border-radius: 50%; background: $surface;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, .12);
    text { font-size: 42rpx; line-height: 42rpx; color: $text-color; margin-top: -6rpx; }
}
.rt__code {
    flex: 0 0 auto; font-size: 24rpx; color: $text-color; background: $surface;
    border-radius: 999rpx; padding: 10rpx 24rpx; box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, .12);
}
.rt__follow {
    margin-left: auto; font-size: 24rpx; color: $text-color-secondary; background: $surface;
    border: 1rpx solid $border-color; border-radius: 999rpx; padding: 10rpx 24rpx;
    box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, .12);
    &--on { color: $brand-color; border-color: $brand-color; }
}
.rt__banner {
    position: absolute; left: 24rpx; right: 24rpx;
    top: calc(var(--status-bar-height, 0px) + 96rpx);
    background: #fff7e6; border: 1rpx solid #ffe1a8; color: #c47b00;
    font-size: 22rpx; border-radius: $radius-md; padding: 14rpx 20rpx;
}
.rt__sheet {
    position: absolute; left: 0; right: 0; bottom: 0;
    background: $surface; border-radius: 28rpx 28rpx 0 0;
    padding: 16rpx 30rpx calc(24rpx + env(safe-area-inset-bottom));
    box-shadow: 0 -6rpx 24rpx rgba(0, 0, 0, .10);
    &--collapsed { padding-bottom: calc(16rpx + env(safe-area-inset-bottom)); }
}
.rt__handle { display: flex; justify-content: center; padding: 8rpx 0 16rpx; }
.rt__bar { width: 72rpx; height: 8rpx; border-radius: 999rpx; background: $border-color; }
.rt__rider {
    display: flex; align-items: center; gap: 20rpx;
}
.rt__avatar {
    width: 80rpx; height: 80rpx; border-radius: 50%; background: $brand-color; color: #fff;
    display: flex; align-items: center; justify-content: center; font-size: 26rpx; flex-shrink: 0;
}
.rt__info { flex: 1; display: flex; flex-direction: column; gap: 6rpx; }
.rt__name { font-size: 30rpx; font-weight: bold; color: $text-color; }
.rt__sub { font-size: 24rpx; color: $text-color-secondary; }
.rt__contact {
    font-size: 24rpx; color: $brand-color; border: 1rpx solid $brand-color;
    border-radius: 999rpx; padding: 8rpx 20rpx; flex-shrink: 0;
}
.rt__matching { font-size: 28rpx; color: $brand-color; padding: 8rpx 0; }
.rt__eta {
    display: flex; align-items: flex-end; justify-content: space-between;
    padding: 20rpx 0 0; margin-top: 16rpx; border-top: 1rpx solid $border-color;
}
.rt__eta-main { display: flex; flex-direction: column; gap: 4rpx; }
.rt__eta-title { font-size: 22rpx; color: $text-color-placeholder; }
.rt__eta-value { font-size: 40rpx; font-weight: bold; color: $text-color; }
.rt__eta-side { display: flex; flex-direction: column; align-items: flex-end; gap: 4rpx; }
.rt__dist { font-size: 24rpx; color: $text-color-secondary; }
.rt__updated { font-size: 22rpx; color: $text-color-placeholder; &--fail { color: #e02020; } }
.rt__tl { padding: 16rpx 0 8rpx; }
.rt__tl-item {
    display: flex; align-items: flex-start;
    &--done .rt__tl-dot { background: $brand-color; }
    &--done .rt__tl-label { color: $text-color; }
    &--active .rt__tl-dot { background: $brand-color; box-shadow: 0 0 0 8rpx rgba(255, 102, 0, .15); }
    &--active .rt__tl-label { color: $brand-color; font-weight: bold; }
}
.rt__tl-dot {
    width: 30rpx; height: 30rpx; border-radius: 50%; background: #eee; color: #fff;
    font-size: 18rpx; display: flex; align-items: center; justify-content: center;
    margin-right: 18rpx; flex-shrink: 0;
}
.rt__tl-label { font-size: 26rpx; color: $text-color-placeholder; padding: 2rpx 0 20rpx; }
.rt__tl-item:last-child .rt__tl-label { padding-bottom: 4rpx; }
.rt__actions { display: flex; justify-content: center; padding-bottom: 8rpx; }
.rt__urge-btn {
    width: 260rpx; height: 68rpx; line-height: 68rpx; font-size: 26rpx;
    border-radius: 999rpx; background: $surface; color: $brand-color;
    border: 1rpx solid $brand-color; padding: 0; margin: 0;
}
.rt__urged { font-size: 24rpx; color: #e02020; background: #fdeaea; border-radius: 999rpx; padding: 10rpx 26rpx; }
.rt__sub {
    margin-top: 16rpx;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8rpx;
}
.rt__sub-btn {
    width: 100%;
    height: 76rpx;
    line-height: 76rpx;
    font-size: 26rpx;
    border-radius: 999rpx;
    background: $brand-color;
    color: #fff;
    padding: 0;
    margin: 0;
}
.rt__sub-hint { font-size: 20rpx; color: $text-color-placeholder; text-align: center; }
</style>

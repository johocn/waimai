<template>
  <view v-if="visible" class="lp">
    <view class="lp__bar">
      <text class="lp__btn" @tap="emit('close')">{{ $t('comp.cancel') }}</text>
      <text class="lp__title">{{ $t('checkout.markPointTitle') }}</text>
      <text class="lp__btn lp__btn--ok" @tap="confirm">{{ $t('comp.confirm') }}</text>
    </view>
    <view class="lp__stage">
      <!-- 地图要等「初始中心」算出来再挂载：H5 的 map 只在初始化时吃中心点，
           先挂默认中心再改 props 会出现停在默认城市、准星与地址不符的问题 -->
      <map
        v-if="ready"
        id="lp-map"
        class="lp__map"
        :latitude="center.lat"
        :longitude="center.lng"
        :scale="17"
        :markers="markers"
        @tap="onTap"
        @regionchange="onRegionChange"
      />
      <view v-else class="lp__loading">
        <text class="lp__loading-text">{{ $t('checkout.lpLocating') }}</text>
      </view>
      <!-- 中心准星：拖动地图，准星所在位置即送达坐标（点击地图亦可直接取点） -->
      <view v-if="ready" class="lp__cross">
        <view class="lp__cross-ring" />
        <view class="lp__cross-dot" />
      </view>
    </view>
    <!-- 重新定位：地址解析失败/顾客在别处时，可手动切到收货地址、我的位置或店铺位置 -->
    <view class="lp__tools">
      <text class="lp__tool" @tap="useAddress">{{ $t('checkout.lpUseAddress') }}</text>
      <text class="lp__tool" @tap="useMyLocation">{{ $t('checkout.lpUseMine') }}</text>
      <text v-if="hasTarget" class="lp__tool" @tap="useTarget">{{ $t('checkout.lpUseShop') }}</text>
    </view>
    <!-- 地址解析不可用时常驻说明：区分「key 未授权域名」与「网络失败」，并给出下一步 -->
    <view class="lp__warn" v-if="geoWarn">
      <text class="lp__warn-text">{{ $t(geoFailHintKey(geoWarn)) }}</text>
    </view>
    <view class="lp__tip">
      <text class="lp__tip-main" v-if="ready && picked">
        {{ $t('checkout.markPointPicked') }}{{ picked.lat.toFixed(6) }}, {{ picked.lng.toFixed(6) }}
      </text>
      <text class="lp__tip-hint">{{ centerHint }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 跨端地图选点：顾客在校外直送地址上标注送达坐标，骑手端才能导航到楼下。
 * - 初始中心按优先级：上次标注 → 收货地址正向解析 → 配送目标(店铺) → 当前定位 → 默认中心；
 *   解析完成前不挂载 map，避免 H5 地图停在默认城市不跟随。
 * - 取点两种方式：拖动地图（准星即送达点，regionchange 回落 getCenterLocation）/ 点击地图。
 * - 微信/支付宝/抖音小程序、App：原生 map 组件；H5：uni-app map（腾讯底图，key 由 main.ts 注入）。
 * 未标注不阻断下单，由结算页提示并二次确认。
 */
import { computed, getCurrentInstance, nextTick, ref, watch } from 'vue';
import {
    forwardGeocodeEx,
    getCurrentPosition,
    geoFailHintKey,
    isValidPoint,
    pickMarkCenter,
    reverseGeocodeEx,
    MARK_DEFAULT_CENTER,
    type GeoAddress,
    type GeoFailReason,
    type GeoPoint,
    type MarkCenterSource,
} from '../utils/geo';
import { useLocaleStore } from '../stores/locale';

const props = withDefaults(defineProps<{
    visible: boolean;
    /** 上次已标注的坐标：重新打开时回到该位置 */
    initial?: { lat: number; lng: number } | null;
    /** 收货地址文本：无历史坐标时正向解析成初始中心 */
    addressHint?: string;
    /** 配送目标坐标（店铺位置）：地址解析与定位都失败时兜底 */
    target?: { lat: number; lng: number } | null;
}>(), { initial: null, addressHint: '', target: null });

const emit = defineEmits<{
    (e: 'close'): void;
    /** 确认送达点；address 为逆地理结果（用于没写地址时自动带出省市区/详细地址），取不到为 null */
    (e: 'picked', p: GeoPoint & { address?: GeoAddress | null }): void;
}>();

const locale = useLocaleStore();
const instance = getCurrentInstance();
const center = ref<GeoPoint>({ ...MARK_DEFAULT_CENTER });
const picked = ref<GeoPoint | null>(null);
const ready = ref(false);
const source = ref<MarkCenterSource>('default');
/** 打开序号：快速开关时丢弃过期的异步解析结果 */
let openSeq = 0;
/**
 * 地址解析不可用的原因（key 未授权该域名 / 未配置 key / 网络失败）。
 * 有值时在面板内常驻一条说明，避免顾客反复点「收货地址」「我的位置」却不知道为什么没反应。
 */
const geoWarn = ref<GeoFailReason | null>(null);
/** 记录一次解析失败：只有真的解析不了才提示，成功则清空 */
function noteGeoFail(reason: GeoFailReason | null): void {
    if (reason) geoWarn.value = reason;
}

const hasTarget = computed(() => isValidPoint(props.target));
const markers = computed(() => (picked.value
    ? [{ id: 1, latitude: picked.value.lat, longitude: picked.value.lng, width: 26, height: 26 }]
    : []));

const sourceLabel = computed(() => {
    switch (source.value) {
        case 'initial': return locale.t('checkout.lpFromInitial');
        case 'address': return locale.t('checkout.lpFromAddress');
        case 'target': return locale.t('checkout.lpFromShop');
        case 'position': return locale.t('checkout.lpFromMine');
        default: return '';
    }
});
const centerHint = computed(() => (sourceLabel.value
    ? locale.t('checkout.lpCenterHint').replace('{s}', sourceLabel.value)
    : locale.t('checkout.lpCenterFallback')));

function mapCtx(): any {
    try {
        return uni.createMapContext('lp-map', instance?.proxy as any);
    } catch {
        return null;
    }
}

function readCenterFromMap(): Promise<GeoPoint | null> {
    return new Promise(resolve => {
        const ctx = mapCtx();
        if (!ctx?.getCenterLocation) return resolve(null);
        ctx.getCenterLocation({
            success: (res: any) => {
                const lat = Number(res?.latitude);
                const lng = Number(res?.longitude);
                resolve(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null);
            },
            fail: () => resolve(null),
        });
    });
}

/** 落中心：设置中心 + 已选坐标，并让已挂载的地图跟着移动 */
async function applyCenter(p: GeoPoint, from: MarkCenterSource, seq: number): Promise<void> {
    if (seq !== openSeq) return;
    center.value = { lat: p.lat, lng: p.lng };
    picked.value = { lat: p.lat, lng: p.lng };
    source.value = from;
    ready.value = true;
    await nextTick();
    const ctx = mapCtx();
    if (ctx?.moveToLocation) {
        try {
            await new Promise<void>(resolve => {
                ctx.moveToLocation({ latitude: p.lat, longitude: p.lng, success: () => resolve(), fail: () => resolve() });
            });
        } catch {
            /* 移动失败不影响取值：center 已更新 */
        }
    }
}

watch(() => props.visible, async (open) => {
    if (!open) return;
    const seq = ++openSeq;
    ready.value = false;
    picked.value = null;
    source.value = 'default';
    geoWarn.value = null;

    // 1) 上次标注：直接回到该位置，不再解析（顾客刚标过，位置最可信）
    if (isValidPoint(props.initial)) {
        await applyCenter(props.initial as GeoPoint, 'initial', seq);
        return;
    }
    // 2) 收货地址正向解析：外卖地址通常比 GPS 更接近真实送达点
    const byAddress = props.addressHint ? await forwardGeocodeEx(props.addressHint) : null;
    if (seq !== openSeq) return;
    if (isValidPoint(byAddress?.value)) {
        await applyCenter(byAddress!.value as GeoPoint, 'address', seq);
        return;
    }
    noteGeoFail(byAddress?.reason ?? null);
    // 3) 配送目标(店铺) → 4) 当前定位 → 5) 默认中心
    // 先放行地图，再异步取定位，避免 4s 定位超时期间整屏空白
    center.value = { ...MARK_DEFAULT_CENTER };
    picked.value = null;
    ready.value = true;
    const pos = await getCurrentPosition();
    if (seq !== openSeq) return;
    const chosen = pickMarkCenter([
        { source: 'target', point: props.target },
        { source: 'position', point: pos },
    ]);
    if (chosen.source === 'default') {
        // 没有任何可信中心：不要拿默认城市冒充「已选坐标」，等顾客手动拖动/点击
        source.value = 'default';
        return;
    }
    await applyCenter(chosen.point, chosen.source, seq);
});

// 店铺坐标是异步拉的（结算页 waimaiStoreList）：到得比面板晚且当前仍是默认中心时补一次定位
watch(() => props.target, async (t) => {
    if (!props.visible || !isValidPoint(t)) return;
    if (source.value !== 'default') return;
    await applyCenter(t as GeoPoint, 'target', openSeq);
});

async function useMyLocation(): Promise<void> {
    const seq = openSeq;
    uni.showLoading({ title: locale.t('checkout.lpLocating'), mask: true });
    try {
        const pos = await getCurrentPosition(true);
        if (!pos) {
            uni.showToast({ title: locale.t('checkout.lpNoPosition'), icon: 'none' });
            return;
        }
        await applyCenter(pos, 'position', seq);
    } finally {
        uni.hideLoading();
    }
}

async function useAddress(): Promise<void> {
    const seq = openSeq;
    const lookup = props.addressHint ? await forwardGeocodeEx(props.addressHint) : null;
    if (!isValidPoint(lookup?.value)) {
        noteGeoFail(lookup?.reason ?? null);
        uni.showToast({
            title: locale.t(geoFailHintKey(lookup?.reason ?? null)),
            icon: 'none',
            duration: 2600,
        });
        return;
    }
    geoWarn.value = null;
    await applyCenter(lookup!.value as GeoPoint, 'address', seq);
}

async function useTarget(): Promise<void> {
    if (!isValidPoint(props.target)) return;
    await applyCenter(props.target as GeoPoint, 'target', openSeq);
}

function onTap(e: any) {
    const d = e?.detail ?? {};
    const lat = Number(d.latitude ?? d.lat);
    const lng = Number(d.longitude ?? d.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    void applyCenter({ lat, lng }, source.value, openSeq);
}

/** 拖动/缩放地图：以地图中心作为送达点（准星即送达点） */
async function onRegionChange(e: any) {
    if (!ready.value) return;
    const type = String(e?.type ?? e?.detail?.type ?? '');
    if (type && type !== 'end') return;
    const causedBy = String(e?.causedBy ?? e?.detail?.causedBy ?? '');
    // 程序化 moveToLocation 也会触发 regionchange，只有顾客拖动/缩放才改已选坐标
    if (causedBy && causedBy !== 'drag' && causedBy !== 'scale') return;
    const fromEvent = e?.detail?.centerLocation ?? e?.centerLocation;
    const lat = Number(fromEvent?.latitude ?? fromEvent?.lat);
    const lng = Number(fromEvent?.longitude ?? fromEvent?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
        picked.value = { lat, lng };
        return;
    }
    const p = await readCenterFromMap();
    if (p && ready.value) picked.value = p;
}

async function confirm(): Promise<void> {
    // 没有可信中心时不能用默认城市的坐标冒充送达点（骑手会被导到外城市）
    if (!picked.value) {
        uni.showToast({ title: locale.t('checkout.lpPickFirst'), icon: 'none' });
        return;
    }
    const point = { ...picked.value };
    // 顺手逆地理：结算页没写地址时可直接用这个结果带出省市区/详细地址，省掉「先写地址再标点」
    const geo = await reverseGeocodeEx(point);
    noteGeoFail(geo.reason);
    emit('picked', { ...point, address: geo.value });
}
</script>

<style scoped lang="scss">
.lp {
    position: fixed;
    inset: 0;
    z-index: 999;
    display: flex;
    flex-direction: column;
    background: #fff;

    &__bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 20rpx 24rpx;
        border-bottom: 1rpx solid rgba(0, 0, 0, .06);
    }

    &__title { font-size: 30rpx; font-weight: 600; }

    &__btn {
        font-size: 28rpx;
        color: #999;

        &--ok { color: #ff6b00; font-weight: 600; }
    }

    &__stage {
        position: relative;
        flex: 1;
        min-height: 0;
    }

    &__map { width: 100%; height: 100%; }

    &__loading {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        background: #f6f7f9;
    }

    &__loading-text { font-size: 26rpx; color: #999; }

    &__cross {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 40rpx;
        height: 40rpx;
        margin: -20rpx 0 0 -20rpx;
        pointer-events: none;
    }

    &__cross-ring {
        position: absolute;
        inset: 0;
        border: 2rpx solid rgba(255, 107, 0, .55);
        border-radius: 50%;
        background: rgba(255, 107, 0, .08);
    }

    &__cross-dot {
        position: absolute;
        left: 50%;
        top: 50%;
        width: 14rpx;
        height: 14rpx;
        margin: -7rpx 0 0 -7rpx;
        border-radius: 50%;
        background: #ff6b00;
        box-shadow: 0 0 0 4rpx rgba(255, 107, 0, .2);
    }

    &__tools {
        display: flex;
        gap: 16rpx;
        padding: 16rpx 24rpx 0;
    }

    &__tool {
        padding: 10rpx 24rpx;
        font-size: 24rpx;
        color: #ff6b00;
        background: rgba(255, 107, 0, .08);
        border-radius: 999rpx;
    }

    &__tip {
        padding: 12rpx 24rpx calc(20rpx + env(safe-area-inset-bottom));
        text-align: center;
    }

    &__tip-main {
        display: block;
        font-size: 26rpx;
        color: #333;
        line-height: 1.5;
    }

    &__tip-hint {
        display: block;
        font-size: 24rpx;
        color: #999;
        line-height: 1.5;
    }

    /* 地址解析不可用（key 未授权域名/网络失败）时的常驻说明 */
    &__warn {
        padding: 16rpx 24rpx;
        background: #fff7e6;
        border-top: 1rpx solid #ffe1a8;
    }

    &__warn-text {
        display: block;
        font-size: 24rpx;
        color: #c47b00;
        line-height: 1.5;
    }
}
</style>

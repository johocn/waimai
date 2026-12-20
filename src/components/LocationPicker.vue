<template>
  <view v-if="visible" class="lp">
    <view class="lp__bar">
      <text class="lp__btn" @tap="emit('close')">{{ $t('comp.cancel') }}</text>
      <text class="lp__title">{{ $t('checkout.markPointTitle') }}</text>
      <text class="lp__btn lp__btn--ok" @tap="confirm">{{ $t('comp.confirm') }}</text>
    </view>
    <!-- 地图选点：点击地图落点，中心即送达坐标（gcj02，与骑手端导航同源） -->
    <map
      id="lp-map"
      class="lp__map"
      :latitude="center.lat"
      :longitude="center.lng"
      :scale="16"
      :markers="markers"
      @tap="onTap"
    />
    <view class="lp__tip">
      <text v-if="picked">{{ $t('checkout.markPointPicked') }} {{ picked.lat.toFixed(6) }}, {{ picked.lng.toFixed(6) }}</text>
      <text v-else>{{ $t('checkout.markPointTip') }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 跨端地图选点：顾客在校外直送地址上标注送达坐标，骑手端才能导航到楼下。
 * - 微信/支付宝/抖音小程序、App：原生 map 组件 @tap 取点
 * - H5：uni-app map 组件（腾讯底图，key 由 main.ts 注入 __uniConfig.qqMapKey）
 * 未标注不阻断下单，由结算页提示并二次确认。
 */
import { computed, ref, watch } from 'vue';
import { forwardGeocode, getCurrentPosition, type GeoPoint } from '../utils/geo';

const props = withDefaults(defineProps<{
    visible: boolean;
    /** 上次已标注的坐标：重新打开时回到该位置 */
    initial?: { lat: number; lng: number } | null;
    /** 收货地址文本：无历史坐标时正向解析成初始中心 */
    addressHint?: string;
}>(), { initial: null, addressHint: '' });

const emit = defineEmits<{ (e: 'close'): void; (e: 'picked', p: GeoPoint): void }>();

const center = ref<GeoPoint>({ lat: 43.8171, lng: 125.3235 });
const picked = ref<GeoPoint | null>(null);

const markers = computed(() => (picked.value
    ? [{ id: 1, latitude: picked.value.lat, longitude: picked.value.lng, width: 26, height: 26 }]
    : []));

watch(() => props.visible, async (open) => {
    if (!open) return;
    picked.value = props.initial ? { ...props.initial } : null;
    if (props.initial) {
        center.value = { ...props.initial };
        return;
    }
    // 初始中心优先级：收货地址解析 → 当前定位 → 上次默认中心
    const byAddress = props.addressHint ? await forwardGeocode(props.addressHint) : null;
    if (byAddress) {
        center.value = byAddress;
        return;
    }
    const pos = await getCurrentPosition();
    if (pos) center.value = pos;
});

function onTap(e: any) {
    const d = e?.detail ?? {};
    const lat = Number(d.latitude);
    const lng = Number(d.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    picked.value = { lat, lng };
    center.value = { lat, lng };
}

function confirm() {
    if (!picked.value) return;
    emit('picked', { ...picked.value });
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

    &__map { flex: 1; width: 100%; }

    &__tip {
        padding: 20rpx 24rpx calc(20rpx + env(safe-area-inset-bottom));
        font-size: 24rpx;
        color: #666;
        line-height: 1.5;
        text-align: center;
    }
}
</style>

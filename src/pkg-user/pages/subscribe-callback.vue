<template>
    <view class="scb">
        <view class="scb__card">
            <view class="scb__icon" :class="ok ? 'scb__icon--ok' : 'scb__icon--no'">
                <text>{{ ok ? '✓' : '!' }}</text>
            </view>
            <text class="scb__title">{{ title }}</text>
            <text class="scb__sub">{{ sub }}</text>
            <button class="scb__btn" @tap="goBack">{{ $t('subscribeCallback.back') }}</button>
        </view>
    </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { confirmSubscribeAuth } from '../../api/mutations/wechat-subscribe';
import { parseSubscribeCallback } from '../../utils/wechat-subscribe';
import { useLocaleStore } from '../../stores/locale';

const locale = useLocaleStore();
const ok = ref(false);

const back = ref('');
/** 微信回跳后 title 区文案：确认成功 / 已取消 / 参数失效 */
const state = ref<'ok' | 'cancel' | 'invalid'>('ok');

const title = ref('');
const sub = ref('');

function applyText() {
    const map = {
        ok: { title: locale.t('subscribeCallback.okTitle'), sub: locale.t('subscribeCallback.okSub') },
        cancel: { title: locale.t('subscribeCallback.cancelTitle'), sub: locale.t('subscribeCallback.cancelSub') },
        invalid: { title: locale.t('subscribeCallback.invalidTitle'), sub: locale.t('subscribeCallback.invalidSub') },
    } as const;
    title.value = map[state.value].title;
    sub.value = map[state.value].sub;
    ok.value = state.value === 'ok';
}

function goBack() {
    if (back.value) {
        uni.redirectTo({
            url: back.value,
            fail: () => uni.reLaunch({ url: '/pages/index/index' }),
        });
        return;
    }
    uni.reLaunch({ url: '/pages/index/index' });
}

onLoad(async (query: any) => {
    const href = typeof location !== 'undefined' ? location.href : '';
    const parsed = parseSubscribeCallback(href);
    const reserved = parsed.reserved || String(query?.reserved ?? '');
    const action = parsed.action;
    const openid = parsed.openid;
    const templateId = parsed.templateId;
    const scene = parsed.scene;
    back.value = parsed.back || String(query?.back ?? '');
    applyText();

    if (!reserved) {
        state.value = 'invalid';
        applyText();
        return;
    }
    if (action !== 'confirm') {
        state.value = 'cancel';
        applyText();
        return;
    }

    try {
        const confirmed = await confirmSubscribeAuth({
            reserved,
            openid: openid || undefined,
            templateId: templateId || undefined,
            action,
            scene: Number.isFinite(scene as number) ? (scene as number) : undefined,
        });
        state.value = confirmed ? 'ok' : 'invalid';
    } catch (_e) {
        state.value = 'invalid';
    }
    applyText();

    if (state.value === 'ok') {
        // 成功后自动回到来源页（骑手跟踪），用户可立刻看到订阅已生效
        setTimeout(goBack, 1200);
    }
});
</script>

<style lang="scss" scoped>
.scb {
    min-height: 100vh;
    background: $bg-color;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 40rpx;
}
.scb__card {
    width: 100%;
    background: $surface;
    border-radius: $radius-lg;
    padding: 56rpx 40rpx 40rpx;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 20rpx;
}
.scb__icon {
    width: 104rpx;
    height: 104rpx;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    text {
        font-size: 52rpx;
        color: #fff;
    }
    &--ok {
        background: $brand-color;
    }
    &--no {
        background: #e0a020;
    }
}
.scb__title {
    font-size: 32rpx;
    font-weight: bold;
    color: $text-color;
    text-align: center;
}
.scb__sub {
    font-size: 26rpx;
    color: $text-color-secondary;
    text-align: center;
    line-height: 1.6;
}
.scb__btn {
    margin-top: 16rpx;
    width: 100%;
    height: 84rpx;
    line-height: 84rpx;
    border-radius: 999rpx;
    background: $brand-color;
    color: #fff;
    font-size: 28rpx;
    padding: 0;
}
</style>

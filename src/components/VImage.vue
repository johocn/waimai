<template>
  <image
    :src="optimizedUrl"
    :mode="mode"
    :lazy-load="true"
    :style="sizeStyle"
    @error="onError"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';

const props = withDefaults(defineProps<{
    src: string;
    width?: string;
    height?: string;
    mode?: string;
    quality?: number;
}>(), {
    width: '100%',
    height: 'auto',
    mode: 'aspectFill',
    quality: 80,
});

const fallback = 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22100%22 height=%22100%22><rect fill=%22%23f5f5f5%22 width=%22100%22 height=%22100%22/></svg>';
const hasError = ref(false);

/**
 * rpx → px：H5 下内联样式不经过 postcss（只有 <style> 里的 rpx 会被编译），
 * 直接把 "104rpx" 写进 style 会被浏览器当成非法值丢弃，图片会退回 uni-image 默认
 * 的 320×240 或被挤成 0 宽，表现为「商品信息里没有图片」。这里统一换算成 px。
 */
function toPx(v: string): string {
    if (!v) return v;
    return String(v).replace(/(-?\d+(?:\.\d+)?)[ru]px/g, (_m, n) => {
        const num = parseFloat(n);
        const px = typeof uni !== 'undefined' && typeof uni.upx2px === 'function' ? uni.upx2px(num) : num / 2;
        return `${Math.round(px * 100) / 100}px`;
    });
}

const optimizedUrl = computed(() => {
    if (hasError.value || !props.src) return fallback;
    // Vendure asset preview 是相对路径（如 preview/c0/xxx.jpg），H5 下浏览器会按当前路由拼接导致 404。
    // 拼上 shop-api 的 origin（与 getShopApiUrl 同源），保证图片能加载。
    let src = props.src;
    if (src.startsWith('preview/') || src.startsWith('source/')) {
        // #ifdef H5
        src = window.location.origin + '/' + src;
        // #endif
        // #ifndef H5
        // 小程序/App 没有 window，但 uni-app 的 image 对相对路径也解析不了，用 API URL 兜底
        src = '/shop-api/' + src;
        // #endif
    }
    // OSS image processing for thumbnails
    if (src.includes(`aliyuncs.com`) || src.includes(`oss`)) {
        return src + `?x-oss-process=image/resize,w_400/quality,q_` + props.quality + `/format,webp`;
    }
    return src;
});

const sizeStyle = computed(() => ({ width: toPx(props.width), height: toPx(props.height) }));

function onError() { hasError.value = true; }
</script>
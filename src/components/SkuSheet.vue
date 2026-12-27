<template>
  <view v-if="visible" class="sku-mask" @click.self="close">
    <view class="sku-sheet">
      <view class="sku-sheet__head">
        <VImage :src="gallery[galleryIndex] || variantAsset" width="200rpx" height="200rpx" @tap="previewImage" />
        <view class="sku-sheet__head-info">
          <text class="sku-sheet__name">{{ product?.name }}</text>
          <view v-if="productTags.length" class="sku-sheet__tags">
            <text v-for="tg in productTags" :key="tg" class="sku-sheet__tag">{{ tg }}</text>
          </view>
          <view class="sku-sheet__meta" v-if="metaText">
            <text v-for="(m, i) in metaText.split(' · ')" :key="i" class="sku-sheet__meta-item">{{ m }}</text>
          </view>
          <PriceTag :price="totalPriceFen" :original-price="originalPriceFen || undefined" :large="true" />
          <text class="sku-sheet__stock">{{ stockText }}</text>
          <text class="sku-sheet__picked">{{ $t('comp.selected').replace('{s}', pickedText).replace('{n}', String(quantity)) }}</text>
        </view>
        <view class="sku-sheet__tools">
          <text class="sku-sheet__share" @click="emit('share', product)">↗</text>
          <text class="sku-sheet__close" @click="close">✕</text>
        </view>
      </view>

      <!-- 商品多图：商品图集 + 规格图 + 主图去重后横滑切换 -->
      <scroll-view v-if="gallery.length > 1" scroll-x class="sku-gallery">
        <image
          v-for="(img, i) in gallery" :key="'gal-' + i" :src="img"
          class="sku-gallery__img" :class="{ 'sku-gallery__img--active': i === galleryIndex }"
          mode="aspectFill" @click="galleryIndex = i"
        />
      </scroll-view>

      <scroll-view scroll-y class="sku-sheet__body">
        <!-- 商品详情：富文本描述（安全清洗后渲染，纯文本回退）+ 商品详情图/视频 -->
        <view class="sku-detail" v-if="richDescription || description || detailAssets.length">
          <text class="sku-detail__title">{{ $t('comp.productDetail') }}</text>
          <rich-text v-if="richDescription" class="sku-detail__rich" :nodes="richDescription" />
          <text v-else-if="description" class="sku-detail__text">{{ description }}</text>
          <view v-if="detailAssets.length" class="sku-detail__imgs">
            <template v-for="(a, i) in detailAssets" :key="'detail-' + i">
              <video
                v-if="isVideoAsset(a)" class="sku-detail__video"
                :src="a.source || a.preview" :poster="a.preview || ''" controls object-fit="contain"
              />
              <image
                v-else class="sku-detail__img" :src="a.preview || a.source" mode="widthFix"
                @click="previewDetailImage(a.preview || a.source)"
              />
            </template>
          </view>
        </view>
        <view v-for="group in optionGroups" :key="group.id" class="sku-group">
          <text class="sku-group__label">{{ group.name }} ({{ group.options.length }})</text>
          <view class="sku-group__options">
            <text
              v-for="opt in group.options"
              :key="opt.id"
              class="sku-option"
              :class="{ active: selected[group.id] === opt.id, disabled: !isOptionEnabled(group, opt) }"
              @click="pickOption(group, opt)"
            >{{ opt.name }}</text>
          </view>
        </view>

        <!-- 套餐内容（P1-2）：配置驱动，仅展示与备餐参考，售价仍由商品价格决定 -->
        <view class="sku-combo" v-if="combo">
          <view class="sku-combo__head">
            <text class="sku-combo__title">{{ combo.title || $t('comp.comboTitle') }}</text>
            <text class="sku-combo__save" v-if="comboSaveFen > 0">{{ $t('comp.comboSave').replace('{v}', (comboSaveFen / 100).toFixed(2)) }}</text>
          </view>
          <text class="sku-combo__items">{{ comboText }}</text>
          <text class="sku-combo__note" v-if="combo.note">{{ combo.note }}</text>
        </view>

        <!-- 加料/小料（P1-2）：多选；仅提交组名+选项名引用，金额由服务端按配置解析 -->
        <view v-for="g in addonGroups" :key="'ag-' + g.name" class="sku-group">
          <view class="sku-group__hd">
            <text class="sku-group__label">{{ g.name }}</text>
            <text class="sku-group__hint" v-if="addonHint(g)">{{ addonHint(g) }}</text>
          </view>
          <view class="sku-group__options">
            <text
              v-for="o in g.options"
              :key="'ao-' + o.name"
              class="sku-option"
              :class="{ active: isAddonPicked(g, o) }"
              @click="toggleAddon(g, o)"
            >{{ o.name }}<text v-if="o.price > 0" class="sku-option__fee">+¥{{ (o.price / 100).toFixed(2) }}</text></text>
          </view>
        </view>

        <view class="sku-qty">
          <text class="sku-qty__label">{{ $t('comp.quantity') }}</text>
          <view class="qty-control">
            <text class="qty-btn" @click="changeQty(-1)">-</text>
            <text class="qty-num">{{ quantity }}</text>
            <text class="qty-btn" @click="changeQty(1)">+</text>
          </view>
        </view>
      </scroll-view>

      <view class="sku-sheet__bar">
        <button class="sku-sheet__btn sku-sheet__btn--cart" :disabled="!canBuy" @click="emitAction('cart')">{{ $t('comp.addToCart') }}</button>
        <button class="sku-sheet__btn sku-sheet__btn--buy" :disabled="!canBuy" @click="emitAction('buy')">{{ $t('comp.buyNow') }}</button>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import VImage from './VImage.vue';
import PriceTag from './PriceTag.vue';
import { useLocaleStore } from '../stores/locale';
import { plainDescription } from '../utils/store-display';
import { sanitizeRichText, hasRichTextMarkup } from '../utils/rich-text';
import { resolveOriginalPrice } from '../utils/store-card';
import {
  parseAddonGroups, parseCombo, addonUnitFee, comboOriginalPrice, comboItemsText,
  type AddonGroupConfig, type AddonSelection, type ComboConfig,
} from '../utils/addon-fee';

const locale = useLocaleStore();

const props = defineProps<{
    visible: boolean;
    product: any;
    /** 秒杀活动（用于详情页 applyFlashSale 联动） */
    activityId?: string;
    /** 上次选择的变体：可用时优先选中（规格记忆） */
    preferredVariantId?: string;
}>();
const emit = defineEmits<{
    (e: 'update:visible', v: boolean): void;
    (e: 'action', payload: { action: 'cart' | 'buy'; variantId: string; quantity: number; addons: AddonSelection[] }): void;
    (e: 'share', product: any): void;
}>();

/** 商品详情：描述纯文本化，空描述不展示详情块 */
const description = computed(() => plainDescription(props.product?.description));
/** 商品详情富文本：原描述含标签时清洗后交 rich-text 渲染，否则走纯文本 */
const richDescription = computed(() => {
    const raw = props.product?.description;
    if (!hasRichTextMarkup(raw)) return '';
    return sanitizeRichText(raw);
});
/** 商品标签：最多展示 3 个 */
const productTags = computed<string[]>(() => {
    const raw = props.product?.customFields?.waimaiProductTags ?? '';
    return String(raw).split(/[,，]/).map(s => s.trim()).filter(Boolean).slice(0, 3);
});
/** 商品详情媒体：商品 assets 图集/视频（按 mimeType 或扩展名识别视频） */
const detailAssets = computed<any[]>(() =>
    (props.product?.assets ?? []).filter((a: any) => a?.preview || a?.source),
);
const detailImages = computed<string[]>(() =>
    detailAssets.value.filter((a: any) => !isVideoAsset(a)).map((a: any) => a.preview || a.source).filter(Boolean),
);
function isVideoAsset(a: any): boolean {
    const mime = String(a?.mimeType || '');
    const src = String(a?.source || a?.preview || '');
    return /^video\//i.test(mime) || /\.(mp4|mov|webm|m3u8)(\?|$)/i.test(src);
}
function previewDetailImage(img: string) {
    const urls = detailImages.value;
    if (!urls.length) return;
    uni.previewImage({ urls, current: img || urls[0] });
}

/** 头部标签：评分 · 评价数 · 月售（无数据不展示） */
const metaText = computed(() => {
    const cf = props.product?.customFields || {};
    const parts: string[] = [];
    const count = Number(cf.reviewCount) || 0;
    if (count > 0) {
        parts.push(`★ ${(Number(cf.reviewRating) || 0).toFixed(1)}`);
        parts.push(locale.t('comp.reviewCountShort').replace('{n}', String(count)));
    }
    const sold = Number(cf.waimaiMonthlySales) || 0;
    if (sold > 0) parts.push(locale.t('comp.monthlySales').replace('{n}', String(sold)));
    return parts.join(' · ');
});

const selected = ref<Record<string, string>>({});
const quantity = ref(1);

const optionGroups = computed(() => props.product?.optionGroups || []);

// ===== 套餐内容（P1-2）=====
const combo = computed<ComboConfig | null>(() => parseCombo(props.product?.customFields?.waimaiCombo));
const comboText = computed(() => comboItemsText(combo.value));
const comboOriginalFen = computed(() => comboOriginalPrice(combo.value));
/** 立省（分）：套餐内含项原价合计 - 当前售价（无原价或售价更低则不展示） */
const comboSaveFen = computed(() => {
    const orig = comboOriginalFen.value;
    const price = Number(currentVariant.value?.priceWithTax || 0);
    return orig != null && orig > price ? orig - price : 0;
});

// ===== 加料/小料（P1-2）=====
const addonGroups = computed<AddonGroupConfig[]>(() => parseAddonGroups(props.product?.customFields?.waimaiAddonGroups));
/** 组名 → 已选选项名列表（保持点击顺序） */
const addonPicked = ref<Record<string, string[]>>({});

function isAddonPicked(g: AddonGroupConfig, o: { name: string }): boolean {
    return (addonPicked.value[g.name] ?? []).includes(o.name);
}

/** 点选加料：再点取消；达到该组 max 时忽略并提示 */
function toggleAddon(g: AddonGroupConfig, o: { name: string }) {
    const cur = [...(addonPicked.value[g.name] ?? [])];
    const idx = cur.indexOf(o.name);
    if (idx >= 0) {
        cur.splice(idx, 1);
    } else {
        const max = Number(g.max ?? 0);
        if (max > 0 && cur.length >= max) {
            uni.showToast({ title: locale.t('comp.addonMaxHint').replace('{n}', String(max)), icon: 'none' });
            return;
        }
        cur.push(o.name);
    }
    addonPicked.value = { ...addonPicked.value, [g.name]: cur };
}

/** 加料组提示：必选/最多/区间 */
function addonHint(g: AddonGroupConfig): string {
    const min = Number(g.min ?? 0);
    const max = Number(g.max ?? 0);
    if (min > 0 && max > 0) return locale.t('comp.addonRangeHint').replace('{a}', String(min)).replace('{b}', String(max));
    if (min > 0) return locale.t('comp.addonRequiredHint').replace('{n}', String(min));
    if (max > 0) return locale.t('comp.addonMaxHint').replace('{n}', String(max));
    return '';
}

/** 提交给后端的加料引用（仅组名 + 选项名） */
const addonSelection = computed<AddonSelection[]>(() => {
    const out: AddonSelection[] = [];
    for (const g of addonGroups.value) {
        for (const n of addonPicked.value[g.name] ?? []) out.push({ g: g.name, n });
    }
    return out;
});

/** 单份加料加价（分）：与后端同口径解析 */
const addonUnitFen = computed(() => addonUnitFee(addonSelection.value, addonGroups.value));
/** 头部展示价格（分）：商品售价 + 单份加料加价 */
const totalPriceFen = computed(() => Number(currentVariant.value?.priceWithTax || 0) + addonUnitFen.value);
/** 划线价（分）：仅高于当前展示价时生效 */
const originalPriceFen = computed(() => resolveOriginalPrice(props.product?.customFields?.waimaiOriginalPrice, totalPriceFen.value));
/** 必选组未满足时禁止加购（后端已按引用解析，前端拦一道体验） */
const addonValid = computed(() => addonGroups.value.every(g => {
    const min = Number(g.min ?? 0);
    return min <= 0 || (addonPicked.value[g.name] ?? []).length >= min;
}));

const currentVariant = computed(() => {
    const variants = props.product?.variants || [];
    if (!variants.length) return null;
    const chosen = Object.values(selected.value);
    if (!chosen.length) return variants[0];
    return variants.find((v: any) => (v.options || []).every((o: any) => chosen.includes(o.id))) || null;
});

const variantAsset = computed(() => currentVariant.value?.featuredAsset?.preview || props.product?.featuredAsset?.preview || '');
/** 商品图集：规格图 / 主图 / 商品 assets 去重合并 */
const galleryIndex = ref(0);
const gallery = computed<string[]>(() => {
    const out: string[] = [];
    const add = (u: any) => { const s = String(u || ''); if (s && !out.includes(s)) out.push(s); };
    add(currentVariant.value?.featuredAsset?.preview);
    add(props.product?.featuredAsset?.preview);
    for (const a of props.product?.assets ?? []) add(a?.preview);
    return out;
});
watch(() => props.visible, (v) => { if (v) galleryIndex.value = 0; });

/** 头部商品图点击放大（第 39 轮）：多规格切换后展示当前变体图；多图时支持左右滑动预览 */
function previewImage() {
    const urls = gallery.value.length ? gallery.value : [variantAsset.value].filter(Boolean);
    if (!urls.length) return;
    uni.previewImage({ urls, current: gallery.value[galleryIndex.value] || variantAsset.value || urls[0] });
}

/** shop-api 库存：枚举 IN_STOCK / LOW_STOCK / OUT_OF_STOCK / null，兼容旧数字库存 */
type StockState = 'out' | 'low' | 'in' | 'unknown';
function stockOf(v: any): StockState {
    const raw = v?.stockLevel;
    if (raw === 'OUT_OF_STOCK') return 'out';
    if (raw === 'LOW_STOCK') return 'low';
    if (raw === 'IN_STOCK') return 'in';
    if (raw == null) return 'unknown';
    const n = Number(raw);
    if (!Number.isFinite(n)) return 'unknown';
    return n <= 0 ? 'out' : 'in';
}

const stockText = computed(() => {
    const v = currentVariant.value;
    if (!v) return locale.t('comp.noStock');
    const state = stockOf(v);
    if (state === 'out') return locale.t('comp.noStock');
    if (state === 'low') return locale.t('comp.lowStock');
    if (state === 'in') {
        const n = Number(v.stockLevel);
        // 仅旧数字库存显示「库存 n」；枚举 IN_STOCK 不显示数字
        if (Number.isFinite(n)) return locale.t('comp.stock').replace('{n}', String(n));
    }
    return '';
});

const canBuy = computed(() => {
    const v = currentVariant.value;
    return !!v && v.enabled !== false && stockOf(v) !== 'out' && addonValid.value;
});

const pickedText = computed(() => {
    const names: string[] = [];
    for (const g of optionGroups.value) {
        const id = selected.value[g.id];
        const opt = (g.options || []).find((o: any) => o.id === id);
        if (opt) names.push(opt.name);
    }
    // 已选加料与规格一起展示，避免只看到规格而忽略加价
    for (const n of addonSelection.value.map(s => s.n)) names.push(n);
    if (names.length) return names.join(' / ');
    // 单规格商品（无规格组）没有「未选」状态：直接显示当前变体名，不出现「请选择规格」
    if (!optionGroups.value.length) return currentVariant.value?.name || locale.t('comp.pickSpec');
    return locale.t('comp.pickSpec');
});

/** 某选项是否可点：把它代入当前已选后，必须能命中一个存在的变体（库存为 0 也算命中但置灰不可选） */
function isOptionEnabled(group: any, opt: any): boolean {
    const trial = { ...selected.value, [group.id]: opt.id };
    const full = optionGroups.value.every((g: any) => !!trial[g.id]);
    if (!full) return true;
    const hit = (props.product?.variants || []).find((v: any) =>
        (v.options || []).every((o: any) => Object.values(trial).includes(o.id)),
    );
    if (!hit) return false;
    if (hit.enabled === false) return false;
    return stockOf(hit) !== 'out';
}

function pickOption(group: any, opt: any) {
    if (!isOptionEnabled(group, opt)) return;
    selected.value = { ...selected.value, [group.id]: opt.id };
}

function changeQty(delta: number) {
    const next = quantity.value + delta;
    if (next < 1) return;
    const raw = currentVariant.value?.stockLevel;
    // 枚举库存（IN_STOCK / LOW_STOCK）不做数量上限，仅旧数字库存保留上限逻辑
    const isEnumStock = raw === 'IN_STOCK' || raw === 'LOW_STOCK' || raw === 'OUT_OF_STOCK';
    const stock = Number(raw);
    if (!isEnumStock && Number.isFinite(stock) && stock > 0 && next > stock) return;
    quantity.value = next;
}

function close() {
    emit('update:visible', false);
}

function emitAction(action: 'cart' | 'buy') {
    if (!canBuy.value || !currentVariant.value) return;
    emit('action', {
        action,
        variantId: currentVariant.value.id,
        quantity: quantity.value,
        addons: addonSelection.value,
    });
}

/** 打开时优先恢复上次选择，否则自动选第一个可用的规格组合 */
watch(
    () => props.visible,
    (v) => {
        if (!v) return;
        const init: Record<string, string> = {};
        const pref = String(props.preferredVariantId || '');
        const prefVariant = pref
            ? (props.product?.variants || []).find((x: any) => String(x.id) === pref && x.enabled !== false && stockOf(x) !== 'out')
            : null;
        if (prefVariant) {
            for (const o of prefVariant.options || []) {
                for (const g of optionGroups.value) {
                    if ((g.options || []).some((x: any) => x.id === o.id)) init[g.id] = o.id;
                }
            }
        } else {
            for (const g of optionGroups.value) {
                const firstOk = (g.options || []).find((o: any) => isOptionEnabled(g, o));
                if (firstOk) init[g.id] = firstOk.id;
            }
        }
        selected.value = init;
        addonPicked.value = {};
        quantity.value = 1;
    },
);
</script>

<style lang="scss" scoped>
.sku-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 200; display: flex; align-items: flex-end; }
.sku-sheet { width: 100%; background: var(--w-surface, #fff); border-top-left-radius: 24rpx; border-top-right-radius: 24rpx; max-height: 80vh; display: flex; flex-direction: column;
    &__head { display: flex; gap: 20rpx; padding: 24rpx; border-bottom: 1rpx solid var(--w-border, #eee); position: relative; }
    &__head-info { flex: 1; display: flex; flex-direction: column; gap: 8rpx; min-width: 0; }
    &__name { font-size: 30rpx; font-weight: 600; color: var(--w-text, #333); }
    &__tags { display: flex; flex-wrap: wrap; gap: 8rpx; }
    &__tag { font-size: 20rpx; line-height: 28rpx; padding: 0 10rpx; border-radius: 6rpx; color: $brand-color; background: $brand-color-light; }
    &__meta { display: flex; flex-wrap: wrap; gap: 8rpx; }
    &__meta-item { font-size: 22rpx; color: var(--w-text-muted, #999); background: var(--w-surface-muted, #f5f5f5); border-radius: 6rpx; padding: 2rpx 10rpx; }
    &__stock { font-size: 24rpx; color: var(--w-text-muted, #999); }
    &__picked { font-size: 24rpx; color: var(--w-text, #666); }
    &__tools { position: absolute; right: 20rpx; top: 12rpx; display: flex; align-items: center; gap: 20rpx; }
    &__share { font-size: 34rpx; color: var(--w-text-muted, #999); padding: 4rpx; }
    &__close { font-size: 32rpx; color: var(--w-text-muted, #ccc); padding: 4rpx; }
    &__body { flex: 1; padding: 0 24rpx; box-sizing: border-box; }
    &__bar { display: flex; gap: 16rpx; padding: 20rpx 24rpx calc(20rpx + env(safe-area-inset-bottom)); border-top: 1rpx solid var(--w-border, #eee); }
    &__btn { flex: 1; height: 80rpx; font-size: 28rpx; border-radius: $radius-md; border: none;
        &--cart { background: $brand-color-light; color: var(--w-brand-text, #ff6600); }
        &--buy { background: $brand-color; color: #fff; }
    }
}
.sku-gallery { display: flex; gap: 12rpx; padding: 16rpx 24rpx 0; white-space: nowrap;
    &__img { width: 108rpx; height: 108rpx; border-radius: 12rpx; flex-shrink: 0; border: 3rpx solid transparent; box-sizing: border-box; }
    &__img--active { border-color: $brand-color; }
}
.sku-detail { padding: 20rpx 0 4rpx; border-bottom: 1rpx solid var(--w-border, #eee);
    &__title { font-size: 26rpx; font-weight: 600; color: var(--w-text, #333); display: block; margin-bottom: 10rpx; }
    &__text { font-size: 24rpx; line-height: 1.6; color: var(--w-text, #666); display: block; }
    &__rich { display: block; font-size: 24rpx; line-height: 1.65; color: var(--w-text, #666); word-break: break-word; }
    &__rich :deep(img) { max-width: 100%; height: auto; display: block; }
    &__imgs { margin-top: 12rpx; display: flex; flex-direction: column; gap: 12rpx; }
    &__img { width: 100%; border-radius: 12rpx; display: block; }
    &__video { width: 100%; height: 420rpx; border-radius: 12rpx; background: #000; display: block; }
}
.sku-group { padding: 20rpx 0;
    &__hd { display: flex; align-items: center; gap: 12rpx; }
    &__label { font-size: 26rpx; color: var(--w-text, #333); }
    &__hint { font-size: 22rpx; color: var(--w-text-muted, #999); }
    &__options { display: flex; flex-wrap: wrap; gap: 12rpx; margin-top: 12rpx; }
}
.sku-option { padding: 10rpx 28rpx; font-size: 24rpx; border: 1rpx solid var(--w-border, #eee); border-radius: $radius-sm; color: var(--w-text, #333);
    &.active { border-color: $brand-color; color: var(--w-brand-text, #ff6600); background: $brand-color-light; }
    &.disabled { color: var(--w-text-muted, #ccc); background: var(--w-surface-muted, #f7f7f7); border-color: var(--w-border, #eee); }
    &__fee { font-size: 22rpx; margin-left: 6rpx; color: $price-color; }
}
.sku-combo { margin-top: 20rpx; padding: 20rpx; background: var(--w-surface-muted, #f7f7f7); border-radius: $radius-sm;
    &__head { display: flex; align-items: center; gap: 12rpx; margin-bottom: 10rpx; }
    &__title { font-size: 26rpx; font-weight: 600; color: var(--w-text, #333); }
    &__save { font-size: 22rpx; color: #fff; background: $brand-color; border-radius: 6rpx; padding: 2rpx 10rpx; }
    &__items { font-size: 24rpx; line-height: 1.6; color: var(--w-text, #666); display: block; }
    &__note { font-size: 22rpx; color: var(--w-text-muted, #999); display: block; margin-top: 8rpx; }
}
.sku-qty { display: flex; align-items: center; justify-content: space-between; padding: 20rpx 8rpx 30rpx 0; box-sizing: border-box;
    &__label { font-size: 26rpx; color: var(--w-text, #333); }
}
.qty-control { display: flex; align-items: center; border: 1rpx solid var(--w-border, #eee); border-radius: $radius-sm; flex-shrink: 0; }
.qty-btn { width: 56rpx; height: 48rpx; text-align: center; line-height: 48rpx; font-size: 28rpx; background: var(--w-surface-muted, #f5f5f5); color: var(--w-text, #333); }
.qty-num { width: 64rpx; height: 48rpx; text-align: center; line-height: 48rpx; font-size: 26rpx; border-left: 1rpx solid var(--w-border, #eee); border-right: 1rpx solid var(--w-border, #eee); color: var(--w-text, #333); }
</style>

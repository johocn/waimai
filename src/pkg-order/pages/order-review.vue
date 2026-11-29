<template>
  <view class="order-review">
    <!-- 已有评价：展示历史内容，仍可在 7 天内修改（后端一单一评覆盖更新） -->
    <view v-if="existing" class="card">
      <text class="card__title">{{ $t('orderReview.existingTitle') }}</text>
      <view class="stars">
        <text v-for="i in 5" :key="'e' + i" class="star" :class="{ off: i > existing.rating }">★</text>
      </view>
      <view v-if="existing.tags?.length" class="tags tags--readonly">
        <text v-for="t in existing.tags" :key="t" class="tag on">{{ tagLabel(t) }}</text>
      </view>
      <text v-if="existing.comment" class="existing-comment">{{ existing.comment }}</text>
      <text class="existing-time">{{ timeText }}</text>
    </view>

    <view class="card">
      <text class="card__title">{{ existing ? $t('orderReview.editTitle') : $t('orderReview.title') }}</text>
      <text class="card__hint">{{ $t('orderReview.hint') }}</text>
      <view class="stars stars--input" @tap="onStoreStarTap">
        <text v-for="i in 5" :key="'s' + i" class="star" :class="{ off: i > rating }">★</text>
      </view>
      <text class="stars__label">{{ ratingLabel }}</text>
      <view class="tags">
        <text
          v-for="t in STORE_TAGS" :key="t"
          class="tag" :class="{ on: picked.includes(t) }"
          @tap="toggleTag(t)"
        >{{ tagLabel(t) }}</text>
      </view>
      <textarea
        v-model="comment"
        class="content"
        :maxlength="300"
        :placeholder="$t('orderReview.ph')"
        placeholder-class="content-ph"
      />
    </view>

    <!-- 骑手评分（有骑手才展示）：沿用 campusRateRider，一单一条幂等更新 -->
    <view v-if="rider" class="card">
      <text class="card__title">{{ $t('orderReview.riderTitle') }}</text>
      <text class="card__hint">{{ $t('orderReview.riderHint') }}</text>
      <view class="stars stars--rider" @tap="onRiderStarTap">
        <text v-for="i in 5" :key="'r' + i" class="star" :class="{ off: i > riderRating }">★</text>
      </view>
      <text class="stars__label">{{ riderRatingLabel }}</text>
      <view class="tags">
        <text
          v-for="t in RIDER_TAGS" :key="t"
          class="tag" :class="{ on: riderPicked.includes(t) }"
          @tap="toggleRiderTag(t)"
        >{{ tagLabel(t) }}</text>
      </view>
    </view>

    <button class="submit" :disabled="submitting" @tap="submit">
      {{ submitting ? $t('orderReview.submitting') : $t('orderReview.submit') }}
    </button>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { fetchOrderReview, submitOrderReview, type OrderReviewRow } from '../../api/queries/order-review';
import { fetchOrderRider } from '../../api/mutations/campus';
import { rateRider } from '../../api/queries/support';
import { useLocaleStore } from '../../stores/locale';

const locale = useLocaleStore();

// 与商品评价同一套业务标签值（提交中文，展示走 i18n）
const STORE_TAGS = ['口味赞', '分量足', '配送快', '包装好', '性价比高'];
const RIDER_TAGS = ['准时', '态度好', '路线熟', '沟通顺畅'];
const TAG_LABELS: Record<string, string> = {
  '口味赞': 'tagTaste', '分量足': 'tagPortion', '配送快': 'tagSpeed', '包装好': 'tagPacking', '性价比高': 'tagValue',
  '准时': 'tagOnTime', '态度好': 'tagAttitude', '路线熟': 'tagRoute', '沟通顺畅': 'tagComm',
};
const LABELS: Record<number, string> = { 1: 'star1', 2: 'star2', 3: 'star3', 4: 'star4', 5: 'star5' };

function tagLabel(t: string): string {
  const key = TAG_LABELS[t];
  return key ? locale.t(`orderReview.${key}`) : t;
}

const orderId = ref('');
const existing = ref<OrderReviewRow | null>(null);
const rider = ref<{ realName?: string } | null>(null);

const rating = ref(5);
const picked = ref<string[]>([]);
const comment = ref('');
const riderRating = ref(5);
const riderPicked = ref<string[]>([]);
const riderTouched = ref(false);
const submitting = ref(false);

const ratingLabel = computed(() => locale.t(`orderReview.${LABELS[rating.value] ?? 'star5'}`));
const riderRatingLabel = computed(() =>
  riderTouched.value ? locale.t(`orderReview.${LABELS[riderRating.value] ?? 'star5'}`) : '',
);
const timeText = computed(() => {
  const v = existing.value?.createdAt;
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
});

onLoad(async (options: any) => {
  orderId.value = String(options?.orderId ?? '');
  if (!orderId.value) return;
  try {
    const row = await fetchOrderReview(orderId.value);
    if (row) {
      existing.value = row;
      rating.value = row.rating;
      picked.value = [...(row.tags ?? [])];
      comment.value = row.comment ?? '';
    }
  } catch (e) { /* 未登录/旧后端：静默，按新评价处理 */ }
  try {
    rider.value = await fetchOrderRider(orderId.value);
  } catch (e) { rider.value = null; }
});

async function onStoreStarTap(e: any) {
  const x = e.changedTouches?.[0]?.clientX ?? e.detail?.x;
  const query = uni.createSelectorQuery();
  query.select('.stars--input').boundingClientRect((rect: any) => {
    if (!rect?.width || x == null) return;
    rating.value = Math.max(1, Math.min(5, Math.ceil((x - rect.left) / (rect.width / 5))));
  }).exec();
}

function onRiderStarTap(e: any) {
  const x = e.changedTouches?.[0]?.clientX ?? e.detail?.x;
  const query = uni.createSelectorQuery();
  query.select('.stars--rider').boundingClientRect((rect: any) => {
    if (!rect?.width || x == null) return;
    riderRating.value = Math.max(1, Math.min(5, Math.ceil((x - rect.left) / (rect.width / 5))));
    riderTouched.value = true;
  }).exec();
}

function toggleTag(t: string) {
  const i = picked.value.indexOf(t);
  if (i >= 0) picked.value.splice(i, 1);
  else picked.value.push(t);
}

function toggleRiderTag(t: string) {
  riderTouched.value = true;
  const i = riderPicked.value.indexOf(t);
  if (i >= 0) riderPicked.value.splice(i, 1);
  else riderPicked.value.push(t);
}

/** 骑手评分失败不阻断订单评价（无骑手/旧后端静默降级） */
async function submitRiderRating(): Promise<void> {
  if (!riderTouched.value || !rider.value) return;
  try {
    await rateRider({
      orderId: orderId.value,
      rating: riderRating.value,
      tags: riderPicked.value.length ? riderPicked.value : undefined,
    });
  } catch (e: any) {
    uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('orderReview.riderFail'), icon: 'none' });
  }
}

async function submit() {
  if (submitting.value) return;
  submitting.value = true;
  try {
    await submitOrderReview({
      orderId: orderId.value,
      rating: rating.value,
      tags: picked.value.length ? picked.value : undefined,
      comment: comment.value.trim() || undefined,
    });
    await submitRiderRating();
    uni.showToast({ title: locale.t('orderReview.done'), icon: 'none' });
    setTimeout(() => uni.navigateBack(), 1200);
  } catch (e: any) {
    uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('orderReview.fail'), icon: 'none' });
  } finally {
    submitting.value = false;
  }
}
</script>

<style lang="scss" scoped>
.order-review { min-height: 100vh; background: #f6f7f9; padding: 24rpx 24rpx 60rpx; }
.card { background: #fff; border-radius: 20rpx; padding: 28rpx; margin-bottom: 20rpx;
  &__title { display: block; font-size: 30rpx; font-weight: 700; color: #1f2329; }
  &__hint { display: block; font-size: 22rpx; color: #8a9099; margin: 10rpx 0 16rpx; line-height: 1.6; }
}
.stars { display: flex; gap: 12rpx; margin: 12rpx 0 6rpx;
  .star { font-size: 52rpx; color: #ff8f1f; line-height: 1; }
  .star.off { color: #e5e6eb; }
}
.stars__label { display: block; font-size: 24rpx; color: #ff8f1f; min-height: 32rpx; }
.tags { display: flex; flex-wrap: wrap; gap: 16rpx; margin: 18rpx 0 8rpx;
  .tag { font-size: 24rpx; color: #5c626b; background: #f2f3f5; border-radius: 999rpx; padding: 10rpx 24rpx; }
  .tag.on { color: #ff6a00; background: #fff3e8; }
}
.tags--readonly .tag.on { color: #5c626b; background: #f2f3f5; }
.content { width: 100%; min-height: 180rpx; margin-top: 16rpx; padding: 20rpx; box-sizing: border-box;
  background: #f7f8fa; border-radius: 14rpx; font-size: 26rpx; color: #1f2329; }
.content-ph { color: #b0b5bd; }
.existing-comment { display: block; font-size: 26rpx; color: #1f2329; line-height: 1.6; margin-top: 8rpx; }
.existing-time { display: block; font-size: 22rpx; color: #8a9099; margin-top: 12rpx; }
.submit { margin-top: 28rpx; background: #ff6a00; color: #fff; font-size: 30rpx; font-weight: 600;
  border-radius: 999rpx; line-height: 88rpx; }
.submit[disabled] { opacity: 0.6; }
</style>

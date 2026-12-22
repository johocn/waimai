<template>
    <view class="hall" :style="picked.size ? { paddingBottom: '200rpx' } : null">
        <view class="topbar">
            <view class="online" :class="{ on }" @tap="toggleOnline">
                <view class="dot"></view><text>{{ on ? $t('riderHome.online') : $t('riderHome.offline') }}</text>
            </view>
            <text class="credit">{{ $t('riderHome.credit').replace('{n}', String(profile?.riderCredit ?? '--')) }}</text>
        </view>
        <!-- 信用分不足：只禁接新单，在途履约照常（避免骑手误以为账号被封） -->
        <view class="credit-warn" v-if="profile && creditBlocked">
            <text>{{ $t('riderHome.creditBlocked').replace('{n}', String(profile?.riderCredit ?? '')) }}</text>
        </view>
        <!-- 审核通过后才展示：身份认证（含后台选定角色）+ 健康 / 保险信息 -->
        <view class="cert-card" v-if="profile">
            <view class="cert-head">
                <text class="cert-title">{{ $t('riderHome.certTitle') }}</text>
                <view class="role-tags" v-if="roles.length">
                    <text v-for="ro in roles" :key="ro" class="role-tag">{{ $t('riderHome.role_' + ro) }}</text>
                </view>
            </view>
            <text class="cert-line">
                {{ $t('riderHome.certName') }}：{{ profile.riderRealName || '—' }} ·
                {{ $t('riderHome.certStudentNo') }}：{{ profile.riderStudentNo || '—' }} ·
                {{ $t('riderHome.certCampus') }}：{{ profile.riderCampus || '—' }}
            </text>
            <view class="cert-row" v-for="it in certItems" :key="it.key">
                <text class="cert-key">{{ $t('riderHome.comp_' + it.key) }}</text>
                <text class="cert-val" :class="'cs-' + it.status">{{ $t('riderHome.certStatus_' + it.status) }}</text>
                <text class="cert-exp" v-if="it.expiry">{{ shortDay(it.expiry) }}</text>
            </view>
            <view class="cert-row">
                <text class="cert-key">{{ $t('riderHome.insHas') }}</text>
                <text class="cert-val" :class="profile.riderHasInsurance ? 'cs-ok' : 'cs-missing'">
                    {{ profile.riderHasInsurance ? $t('riderHome.insYes') : $t('riderHome.insNo') }}
                </text>
                <text class="cert-exp" v-if="profile.riderHasInsurance && profile.riderInsuranceExpiry">
                    {{ shortDay(profile.riderInsuranceExpiry) }}
                </text>
            </view>
        </view>
        <!-- 接单方式说明：自营单 / 一键接单 / 接力单 的定义与注意事项（可收起） -->
        <view class="guide">
            <view class="guide-head" @tap="guideOpen = !guideOpen">
                <text class="guide-title">{{ $t('riderHome.guideTitle') }}</text>
                <text class="guide-toggle">{{ guideOpen ? $t('riderHome.guideCollapse') : $t('riderHome.guideExpand') }}</text>
            </view>
            <view v-if="guideOpen" class="guide-body">
                <view class="guide-item">
                    <text class="guide-h">{{ $t('riderHome.guide_orderTitle') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_orderDesc') }}</text>
                </view>
                <view class="guide-item">
                    <text class="guide-h">{{ $t('riderHome.guide_ownedTitle') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_ownedDesc') }}</text>
                </view>
                <view class="guide-item">
                    <text class="guide-h">{{ $t('riderHome.guide_relayTitle') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_relayDesc') }}</text>
                </view>
                <view class="guide-item">
                    <text class="guide-h">{{ $t('riderHome.guide_reserveTitle') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_reserveDesc') }}</text>
                </view>
                <view class="guide-item">
                    <text class="guide-h">{{ $t('riderHome.guide_grabTitle') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_grabDesc') }}</text>
                </view>
                <view class="guide-item">
                    <text class="guide-h">{{ $t('riderHome.guide_notesTitle') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_noteCash') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_noteCheck') }}</text>
                    <text class="guide-p">{{ $t('riderHome.guide_noteSla') }}</text>
                </view>
            </view>
        </view>
        <!-- 进行中任务：接单后退出/重新进入大厅时仍能看到自己的未完成订单（大厅只查待抢单，不含已接单） -->
        <view v-if="activeTasks.length" class="task active-task" @tap="goDelivering">
            <view class="active-head">
                <text class="active-title">{{ $t('riderHome.activeTitle').replace('{n}', String(activeTasks.length)) }}</text>
                <text class="active-go">{{ $t('riderHome.activeGo') }} ›</text>
            </view>
            <text class="active-sum">{{ activeSummary }}</text>
        </view>
        <!-- P2-5 合规提醒：健康证/保险过期或背调未通过 → 禁止接单（后端同样拦截） -->
        <view class="comp-warn" v-if="compLevel !== 'ok'" :class="'cw-' + compLevel">
            <text class="cw-t">{{ $t('riderHome.compTip_' + compLevel) }}</text>
            <text class="cw-d" v-if="compDetail">{{ compDetail }}</text>
        </view>
        <!-- 骑手评分（用户 1-5 星均分）+ 班次/申诉入口 -->
        <view class="quick">
            <text class="rating">
                {{ $t('riderHome.rating').replace('{r}', avgText).replace('{n}', String(rating?.ratingCount ?? 0)) }}
            </text>
            <view class="quick-links">
                <navigator class="qlink" url="/pkg-rider/pages/rider-shifts" hover-class="none">{{ $t('riderHome.myShifts') }}</navigator>
                <navigator class="qlink" url="/pkg-rider/pages/rider-earning" hover-class="none">{{ $t('riderHome.myEarning') }}</navigator>
                <navigator class="qlink" url="/pkg-rider/pages/rider-appeal" hover-class="none">{{ $t('riderHome.appeal') }}</navigator>
            </view>
        </view>
        <!-- 我的评价（P3-3）：均分之外展示逐条评分/标签/留言 -->
        <view class="reviews" v-if="reviews.length">
            <text class="rv-title">{{ $t('riderHome.reviewsTitle') }}</text>
            <view v-for="rv in reviews" :key="rv.id" class="rv">
                <view class="rv-head">
                    <text class="rv-stars">{{ '★'.repeat(rv.rating) }}<text class="rv-stars-off">{{ '★'.repeat(5 - rv.rating) }}</text></text>
                    <text class="rv-time">{{ shortDate(rv.createdAt) }}</text>
                </view>
                <text v-if="rv.tags && rv.tags.length" class="rv-tags">{{ rv.tags.join(' · ') }}</text>
                <text v-if="rv.comment" class="rv-comment">{{ rv.comment }}</text>
            </view>
        </view>
        <navigator class="jh-entry" url="/pkg-jianghu/pages/jh-hall" hover-class="none">
            <view class="jh-ic">江</view>
            <view class="jh-b">
                <text class="jh-h">{{ $t('riderHome.jhTitle') }}</text>
                <text class="jh-p">{{ $t('riderHome.jhDesc') }}</text>
            </view>
            <text class="jh-go">{{ $t('riderHome.jhGo') }}</text>
        </navigator>
        <view class="hint" v-if="!on">{{ $t('riderHome.offlineHint') }}</view>
        <!-- 自营任务池（邻达帮骑手）：接单后本人取货送达（R1/R2 到校园交接点，R3 直送学生）。
             双角色时先接自营单，所以这块排在最前面 -->
        <view v-if="on && canOwned && ownedTasks.length" class="owned-block">
            <view class="owned-head">
                <text class="owned-title">{{ $t('riderHome.ownedTitle') }}</text>
                <text class="owned-desc">{{ $t('riderHome.ownedDesc') }}</text>
            </view>
            <!-- P1-4 第一段波次：同商户+同交接点的转自营单共用一个组，一次接走 -->
            <view v-for="w in ownedWaves" :key="'wave-' + w.gid" class="task owned-task">
                <view class="task-head">
                    <text class="order-code">{{ $t('riderHome.waveTitle').replace('{n}', String(w.list.length)) }}</text>
                    <text class="fee">¥{{ fmt(w.list.reduce((s: number, t: any) => s + runnerFee(t), 0)) }}</text>
                </view>
                <text class="task-addr">{{ storeLabel(w.list[0]) }} · {{ w.list[0].customFields?.campusZone || '' }} {{ w.list[0].customFields?.handoverPointName || '' }}</text>
                <text class="task-items" v-if="waveItems(w)">{{ waveItems(w) }}</text>
                <text class="task-handover">{{ w.list.map((t: any) => '#' + t.code).join(' / ') }}</text>
                <button class="grab" :disabled="ownedGrabbing" @tap.stop="acceptOwnedWave(w)">
                    {{ ownedGrabbing ? $t('riderHome.locking') : $t('riderHome.waveAccept').replace('{n}', String(w.list.length)) }}
                </button>
            </view>
            <view v-for="t in ownedSingles" :key="'owned-' + t.id" class="task owned-task">
                <view class="task-head">
                    <text class="order-code">#{{ t.code }}</text>
                    <text class="fee">¥{{ fmt(runnerFee(t)) }}</text>
                </view>
                <text class="task-addr">{{ storeLabel(t) }} · {{ t.customFields?.campusZone || '' }} {{ buildingName(t) }}<text v-if="t.customFields?.deliveryDetail"> · {{ t.customFields.deliveryDetail }}</text></text>
                <text class="task-items" v-if="t.itemSummary">{{ itemText(t) }}</text>
                <text class="task-handover" v-if="relayOrder(t) && t.customFields?.handoverPointName">
                    {{ $t('riderHome.handoverPoint') }}：{{ t.customFields.handoverPointName }}
                </text>
                <text class="task-route">{{ ['R1', 'R2'].includes(t.customFields?.fulfillmentRoute ?? '') ? $t('riderHome.ownedRelay') : $t('riderHome.ownedDirect') }}</text>
                <button class="grab" :disabled="ownedGrabbing" @tap.stop="acceptOwned(t)">
                    {{ ownedGrabbing ? $t('riderHome.locking') : $t('riderHome.ownedAccept') }}
                </button>
            </view>
        </view>
        <!-- 自营池暂时没有单：明确说一句，避免骑手误以为「接不了自营单」 -->
        <view v-if="on && canOwned && !ownedTasks.length && !ownedInFlight && !ownedError" class="owned-empty">
            <text class="oe-t">{{ $t('riderHome.ownedEmpty') }}</text>
        </view>
        <!-- 自营池加载失败：明确提示并可重试，不能伪装成「暂无自营单」 -->
        <view class="load-err" v-if="on && ownedError && !loadError">
            <text class="le-txt">{{ ownedError }}</text>
            <text class="le-retry" @tap="refresh">{{ $t('riderHome.retry') }}</text>
        </view>
        <!-- 双角色且自营单还在手上：接力单暂不开放，先说明为什么看不到 -->
        <view v-if="showOwnFirstTip" class="own-first">
            <text class="of-t">{{ $t('riderHome.ownFirstTitle') }}</text>
            <text class="of-p">{{ $t('riderHome.ownFirstTip') }}</text>
        </view>
        <!-- 接力预约（P0）：第一段货未到先锁定，货到交接点自动转为你的任务，避免货等人 -->
        <view v-if="on && canRelay && relayList.length" class="relay-block">
            <view class="owned-head">
                <text class="owned-title">{{ $t('riderHome.relayTitle') }}</text>
                <text class="owned-desc">{{ $t('riderHome.relayDesc') }}</text>
            </view>
            <view v-for="t in relayList" :key="'relay-' + t.id" class="task relay-task">
                <view class="task-head">
                    <text class="order-code">#{{ t.code }}</text>
                    <text class="fee">¥{{ fmt(runnerFee(t)) }}</text>
                </view>
                <text class="task-addr">{{ t.channelName || '' }} · {{ t.campusZone || '' }} {{ buildingMap[String(t.buildingId ?? '')] ?? '' }}</text>
                <text class="task-handover" v-if="t.handoverPointName">
                    {{ $t('riderHome.handoverPoint') }}：{{ t.handoverPointName }}
                </text>
                <text class="task-handover relay-addr" v-if="t.handoverPointAddress">📍 {{ t.handoverPointAddress }}</text>
                <text class="task-handover" v-if="t.handoverSlot">
                    {{ $t('riderHome.slotNo').replace('{s}', t.handoverSlot) }}
                </text>
                <text v-if="t.reservedByMe && t.arrived" class="relay-eta relay-arrived">{{ $t('riderHome.relayArrived') }}</text>
                <text v-if="t.reservedByMe && t.arrived" class="relay-tip">{{ $t('riderHome.relayPickupTip') }}</text>
                <text v-else class="relay-eta">
                    {{ $t('riderHome.relayEta').replace('{t}', etaText(t)) }}<text v-if="t.reservedByMe"> · {{ expireText(t) }}</text>
                </text>
                <view v-if="!t.reservedByMe" class="relay-actions">
                    <button v-if="t.reservedByOther" class="grab" disabled>{{ $t('riderHome.relayReservedByOther') }}</button>
                    <button v-else class="grab" :disabled="relayBusy === String(t.id)" @tap.stop="reserve(t)">
                        {{ relayBusy === String(t.id) ? $t('riderHome.locking') : $t('riderHome.relayReserve') }}
                    </button>
                </view>
                <view v-else class="relay-actions">
                    <button class="grab" @tap.stop="openHandover(t)">
                        {{ t.arrived ? $t('riderHome.relayPickup') : $t('riderHome.relayNavigate') }}
                    </button>
                    <text v-if="!t.arrived" class="relay-release" @tap.stop="release(t)">{{ $t('riderHome.relayRelease') }}</text>
                </view>
            </view>
        </view>
        <!-- 加载失败要和“成功但为空”区分：失败时保留旧列表并明确提示，不伪装成暂无订单 -->
        <view class="load-err" v-if="on && loadError">
            <text class="le-txt">{{ loadError }}</text>
            <text class="le-retry" @tap="refresh">{{ $t('riderHome.retry') }}</text>
        </view>
        <EmptyState v-if="on && !loadError && !ownedError && !loading && !hallList.length && !ownedTasks.length && !relayList.length" :text="$t('riderHome.empty')" />
        <view v-else-if="on && hallList.length" class="tasks">
            <view v-for="t in hallList" :key="t.id" class="task" :class="{ taken: takenIds.has(t.id), sel: picked.has(t.id) }" @tap="togglePick(t)">
                <view class="task-head">
                    <view class="pick" :class="{ on: picked.has(t.id) }"><text v-if="picked.has(t.id)">✓</text></view>
                    <text class="order-code">#{{ t.code }}<text v-if="isUrgent(t)" class="urgent">{{ $t('riderHome.urgent') }}</text><text v-if="routeCount(t) > 1" class="route-tag">{{ $t('riderHome.routeTag').replace('{n}', String(routeCount(t))) }}</text></text>
                    <text class="fee">¥{{ fmt(runnerFee(t)) }}</text>
                </view>
                <text class="task-addr">{{ storeLabel(t) }} · {{ t.customFields?.campusZone || '' }} {{ buildingName(t) }}<text v-if="t.customFields?.deliveryDetail"> · {{ t.customFields.deliveryDetail }}</text></text>
                <text class="task-items" v-if="t.itemSummary">{{ itemText(t) }}</text>
                <text class="task-handover" v-if="relayOrder(t) && t.customFields?.handoverPointName">
                    {{ $t('riderHome.handoverPoint') }}：{{ t.customFields.handoverPointName }}
                </text>
                <text class="task-handover" v-if="t.customFields?.handoverSlot">
                    {{ $t('riderHome.slotNo').replace('{s}', t.customFields.handoverSlot) }}
                </text>
                <text class="task-route">{{ ['R1', 'R2'].includes(t.customFields?.fulfillmentRoute ?? '') ? $t('riderHome.routeR1') : $t('riderHome.routeDirect') }}</text>
                <button class="grab" :disabled="grabbing || batching || takenIds.has(t.id)" @tap.stop="grab(t)">
                    {{ takenIds.has(t.id) ? $t('riderHome.taken') : grabbing ? $t('riderHome.locking') : $t('riderHome.grab') }}
                </button>
            </view>
        </view>
        <!-- P3-3 批量接单：勾选任意多单一次提交（同渠道 ≤10，逐单结果独立） -->
        <view v-if="picked.size" class="batchbar">
            <text class="bb-count">{{ $t('riderHome.picked').replace('{n}', String(picked.size)) }}</text>
            <text class="bb-clear" @tap="clearPicked">{{ $t('riderHome.pickClear') }}</text>
            <button class="bb-go" :disabled="batching || grabbing" @tap="grabBatch">
                {{ batching ? $t('riderHome.locking') : $t('riderHome.batchGrab').replace('{n}', String(picked.size)) }}
            </button>
        </view>
    </view>
</template>

<script setup lang="ts">
import { fmtUser } from '../../utils/datetime';
import { computed, ref } from 'vue';
import { onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { fetchHall, fetchMyTasks, fetchOwnedPool, grabOrder, grabOrders, fetchBuildingMap, fetchRelayBoard, reserveRelay, releaseRelay, fetchRiderHallState, type RiderHallState } from '../../api/queries/hall';
import { acceptOwnedTask } from '../../api/queries/task-actions';
import { myRiderProfile, riderOnline, riderHeartbeat } from '../../api/queries/rider';
import { fetchMyRiderRating, fetchMyRiderReviews } from '../../api/queries/support';
import { useAuthStore } from '../../stores/auth';
import { useLocaleStore } from '../../stores/locale';
import { classifyLoadError } from '../../utils/load-error';
import { collectWaveOrderIds, groupOwnedWaves } from '../../utils/relay';
import { detectNavEnv, executeNavPlan, getNavKey, isH5Runtime, locateRider, planNav, primeLocation, toPoint, type NavPoint } from '../../modules/nav';
import EmptyState from '../../components/EmptyState.vue';

const auth = useAuthStore();
const locale = useLocaleStore();
const on = ref(false);
const profile = ref<any>(null);
const rating = ref<any>(null);
const reviews = ref<any[]>([]);
const avgText = computed(() => {
    const n = Number(rating.value?.avgRating);
    return rating.value?.ratingCount ? (Number.isFinite(n) ? n.toFixed(1) : '--') : '--';
});

/* ===== P2-5 合规：与后端 rider-compliance.ts 同口径（blocked > pending > expiring > ok） ===== */
const compLevel = computed(() => {
    const c = profile.value?.compliance;
    if (!c) return 'ok';
    if (c.blocked) return 'blocked';
    if (c.pending) return 'pending';
    if ((c.items || []).some((i: any) => i.status === 'expiring')) return 'expiring';
    return 'ok';
});

/** 异常项摘要：健康证 · 2026-08-01 / 背景调查 · 未通过 */
const compDetail = computed(() => {
    const items = (profile.value?.compliance?.items || []).filter((i: any) => i.status !== 'ok');
    return items
        .map((i: any) => locale.t('riderHome.comp_' + i.key) + (i.expiry ? ' · ' + shortDay(i.expiry) : ''))
        .join(' / ');
});

/** 后台选定的角色（owned=邻达帮骑手、campus=拾光传信者） */
const roles = computed<string[]>(() => {
    const raw = profile.value?.riderRoles;
    return Array.isArray(raw) ? raw.filter(Boolean) : [];
});

/** 认证卡展示项：健康证与保险（背调属内部风控，不在骑手端展示） */
const certItems = computed<any[]>(() =>
    (profile.value?.compliance?.items || []).filter((i: any) => i.key === 'healthCert' || i.key === 'insurance'),
);

/** 接单方式说明默认收起：大厅首屏优先展示可接的单，规则点开再看 */
const guideOpen = ref(false);

/** 信用分低于 60：只禁「接新单/上线」，在途配送、导航、联系顾客照常（页头明确告知） */
const creditBlocked = computed(() => Number(profile.value?.riderCredit ?? 100) < 60);

function shortDay(v?: string): string {
    return fmtUser(v, 'date');
}

/** 评价时间显示为 MM-DD HH:mm（列表只展示最近 5 条，无需完整年份） */
function shortDate(v?: string): string {
    return fmtUser(v, 'mdhm');
}
const tasks = ref<any[]>([]);
const ownedTasks = ref<any[]>([]);
/** 接力预约（P0）：ETA 进入窗口的 R1/R2 单 + 本人已预约单 */
const relayTasks = ref<any[]>([]);
/** 进行中任务：大厅接口只返回待抢单，已接单未完成的单必须单独查询，否则退出配送页后无处可回 */
const myTasks = ref<any[]>([]);
const activeTasks = computed(() => myTasks.value.filter((t: any) =>
    ['assigned', 'in_progress', 'exception'].includes(String(t.customFields?.deliveryStatus ?? '')),
));
const activeSummary = computed(() => {
    const list = activeTasks.value;
    const head = list.slice(0, 2)
        .map((t: any) => `#${t.code}${t.customFields?.campusZone ? ' · ' + t.customFields.campusZone : ''}`)
        .join('，');
    return head + (list.length > 2 ? ' …' : '');
});

/** P1-4 第一段波次：自营池内同 routeGroupId ≥2 单聚合为一张波次卡（后端按店铺+交接点打组） */
const ownedWaves = computed(() => groupOwnedWaves(ownedTasks.value));
const ownedWaveIds = computed(() => collectWaveOrderIds(ownedWaves.value));
const ownedSingles = computed(() => ownedTasks.value.filter((t: any) => !ownedWaveIds.value.has(String(t.id))));

/** 角色未知（老账号未配 riderRoles）时不拦，保持原有全部可见 */
const roleKnown = computed(() => roles.value.length > 0);
/** 后端门禁（campusRiderHallState）：有则完全按它显隐，避免前后端各算一遍再次跑偏 */
const hallState = ref<RiderHallState | null>(null);
/** 邻达帮骑手：可接自营单（第一段） */
const canOwned = computed(() => (hallState.value
    ? hallState.value.canOwn
    : (!roleKnown.value || roles.value.includes('owned'))));
/** 拾光传信者：可接接力单 / 一键接单（第二段） */
const canCampus = computed(() => (hallState.value
    ? hallState.value.canCampus
    : (!roleKnown.value || roles.value.includes('campus'))));

/** 自营单已接未送达交接点（hallStatus=owned_dispatched）：先把它送到交接点，接力单才开放 */
const ownedInFlight = computed(() => (hallState.value
    ? hallState.value.ownInFlight > 0
    : myTasks.value.some((t: any) => String(t.customFields?.hallStatus ?? '') === 'owned_dispatched')));
/** 接力单是否开放：后端门禁优先（canRelay 已含「有 campus 角色且无在途自营单」） */
const canRelay = computed(() => (hallState.value
    ? hallState.value.canRelay
    : canCampus.value && !ownedInFlight.value));
/** 已被本人预约的接力单不受门禁影响：否则在途时连自己的预约都看不到、也释放不了 */
const relayList = computed(() => (canRelay.value
    ? relayTasks.value
    : relayTasks.value.filter((t: any) => t.reservedByMe)));
/** 第二段大厅单：没有 campus 角色就不展示 */
const hallList = computed(() => (canCampus.value ? tasks.value : []));
/** 双角色骑手手上有自营单在途 → 提示「先送到交接点」 */
const showOwnFirstTip = computed(() => on.value
    && (hallState.value ? hallState.value.ownFirst : (canOwned.value && canCampus.value && ownedInFlight.value))
    && relayTasks.value.some((t: any) => !t.reservedByMe));
const relayBusy = ref('');
const loading = ref(true);
const loadError = ref('');
/** 自营任务池单独的错误：失败时必须提示，不能伪装成「暂无自营单」 */
const ownedError = ref('');
const grabbing = ref(false);
const batching = ref(false);
const ownedGrabbing = ref(false);
const picked = ref<Set<string>>(new Set());
const takenIds = ref(new Set<string>());
const buildingMap = ref<Record<string, string>>({});
let pollTimer: any = null;
let beatTimer: any = null;

onShow(async () => {
    if (!auth.token) {
        return uni.redirectTo({ url: '/pages/login/index?redirect=' + encodeURIComponent('/pkg-rider/pages/rider-home') });
    }
    stopTimers();
    profile.value = await myRiderProfile().catch(() => null);
    if (profile.value?.riderStatus !== 'approved') {
        return uni.redirectTo({ url: '/pkg-rider/pages/rider-join' });
    }
    rating.value = await fetchMyRiderRating().catch(() => null);
    reviews.value = await fetchMyRiderReviews(0, 5).catch(() => []);
    buildingMap.value = await fetchBuildingMap().catch(() => ({}));
    await refresh();
    pollTimer = setInterval(refresh, 10000);      // spec §6.1 大厅轮询 10s
    beatTimer = setInterval(() => { if (on.value) riderHeartbeat().catch(() => {}); }, 30000);  // 在线才心跳 30s
    // 大厅也要导航到交接点：进页面即预热定位（微信 JS-SDK 初始化慢，不能等点导航才开始）
    primeLocation();
});
// 定时器清理必须同时挂 onHide 与 onUnload：抢单成功走 redirectTo（触发 onUnload 而非
// onHide），只挂 onHide 会泄漏轮询循环（每循环 = 1 店铺列表 + 27 渠道请求/10s）；
// onShow 先 stopTimers 防止重复进入叠加多组定时器。
function stopTimers() { clearInterval(pollTimer); clearInterval(beatTimer); pollTimer = null; beatTimer = null; }
onHide(stopTimers);
onUnload(stopTimers);

function fmt(fen: number) { return (fen / 100).toFixed(2); }

/** 跑腿费 = 运费（跑腿单运费即跑腿费）+ 小费 */
function runnerFee(t: any) { return (t.shipping ?? 0) + (t.customFields?.tip ?? 0); }

function buildingName(t: any) {
    const id = t.customFields?.buildingId;
    return buildingMap.value[String(id)] ?? '';
}

/** 店铺名优先取下单快照（channelName 是渠道 code，如 t21） */
function storeLabel(t: any) {
    return String(t.customFields?.storeName || t.channelName || '');
}

/** 商品摘要 + 总件数：接单前核对商品（后端 itemSummary/itemCount） */
function itemText(t: any) {
    const summary = String(t.itemSummary ?? '');
    const count = Number(t.itemCount ?? 0);
    if (!summary) return '';
    return count > 0 ? `${summary} · ${locale.t('riderHome.itemCount').replace('{n}', String(count))}` : summary;
}

/** 波次组商品摘要：多单合并展示，避免逐单过长 */
function waveItems(w: any) {
    const list = (w?.list ?? []) as any[];
    const count = list.reduce((n, t) => n + Number(t.itemCount ?? 0), 0);
    const summary = list.map((t) => String(t.itemSummary ?? '')).filter(Boolean).join(' / ');
    if (!summary) return '';
    return count > 0 ? `${summary} · ${locale.t('riderHome.itemCount').replace('{n}', String(count))}` : summary;
}

/** 进入配送中页继续处理已接单任务 */
function goDelivering() {
    uni.navigateTo({ url: '/pkg-rider/pages/rider-delivering' });
}

/** 接力单（R1/R2）：展示交接点，便于第一段送达 / 第二段取货 */
function relayOrder(t: any) {
    return ['R1', 'R2'].includes(String(t.customFields?.fulfillmentRoute ?? ''));
}

/** 滞留超 5 分钟 = 加急（后端排序已置顶，前端加徽标提示） */
function isUrgent(t: any) {
    const at = t.customFields?.hallEnteredAt ?? t.createdAt;
    return at ? Date.now() - new Date(at).getTime() > 5 * 60_000 : false;
}

/** plan 3.3 顺路组：同 routeGroupId 的大厅 open 单数（>1 显示徽标，抢单自动整组接走） */
function routeCount(t: any) {
    const gid = t.customFields?.routeGroupId;
    if (!gid) return 1;
    return tasks.value.filter((x: any) => x.customFields?.routeGroupId === gid).length;
}

/** 单个请求失败不影响其它区块：把结果包成 {ok,value,error}，由调用方决定要不要提示 */
function settle<T>(p: Promise<T>): Promise<{ ok: boolean; value?: T }> {
    return p.then(value => ({ ok: true, value })).catch(() => ({ ok: false }));
}

async function refresh() {
    if (!tasks.value.length) loading.value = true;
    try {
        const [list, ownedRes, relayRes, mineRes, gateRes] = await Promise.all([
            fetchHall(),
            // 自营池失败不能静默成空数组：那会让骑手以为「没有自营单」，实际是加载失败
            settle(fetchOwnedPool()),
            // 预约看板失败不影响大厅主流程（老版本后端无该查询时静默为空）
            settle(fetchRelayBoard()),
            // 进行中任务失败同样不阻塞大厅
            settle(fetchMyTasks()),
            // 门禁状态：失败回落到本地角色判断（保证老后端/网络抖动时入口不消失）
            settle(fetchRiderHallState()),
        ]);
        tasks.value = list;
        ownedTasks.value = ownedRes.ok ? (ownedRes.value as any[]) : [];
        ownedError.value = ownedRes.ok ? '' : locale.t('riderHome.ownedLoadFail');
        relayTasks.value = relayRes.ok ? (relayRes.value as any[]) : [];
        myTasks.value = mineRes.ok ? (mineRes.value as any[]) : [];
        hallState.value = gateRes.ok ? (gateRes.value as RiderHallState) : null;
        loadError.value = '';
        // 勾选态跟着大厅刷新收敛：已被别人接走的单自动去掉，避免批量提交时整批失败
        if (picked.value.size) {
            const alive = new Set(tasks.value.map((t: any) => t.id));
            picked.value = new Set([...picked.value].filter((id) => alive.has(id)));
        }
    } catch (e: any) {
        // 失败保留旧列表（不清空）：优先透出后端 message（如「当前信用分 45，低于 60…」），无有效信息时给通用文案
        const raw = String(e?.response?.errors?.[0]?.message || e?.message || '');
        loadError.value = classifyLoadError(e) === 'forbidden'
            ? locale.t('riderHome.loadForbidden')
            : (raw && !/network error|failed to fetch|request failed/i.test(raw) ? raw : locale.t('riderHome.loadFail'));
    } finally {
        loading.value = false;
    }
}

/** 接自营任务：接单后进入在途页取货/送达（R1/R2 送交接点，R3 直送学生） */
async function acceptOwned(t: any) {
    ownedGrabbing.value = true;
    try {
        await acceptOwnedTask(t.id, t.channelToken);
        uni.redirectTo({ url: '/pkg-rider/pages/rider-delivering' });
    } catch (e: any) {
        const msg: string = e?.response?.errors?.[0]?.message || e?.message || locale.t('riderHome.ownedAcceptFail');
        uni.showToast({ title: msg.slice(0, 40), icon: 'none' });
        await refresh();
    } finally {
        ownedGrabbing.value = false;
    }
}

/* ===== P1-4 第一段波次：一次接走同组多单（逐单独立提交，失败不影响其余） ===== */
async function acceptOwnedWave(w: { list: any[] }) {
    if (ownedGrabbing.value) return;
    ownedGrabbing.value = true;
    let ok = 0;
    let firstErr = '';
    try {
        for (const t of w.list) {
            try {
                await acceptOwnedTask(t.id, t.channelToken);
                ok += 1;
            } catch (e: any) {
                firstErr = firstErr
                    || e?.response?.errors?.[0]?.message || e?.message || locale.t('riderHome.ownedAcceptFail');
            }
        }
        if (ok) {
            uni.showToast({ title: locale.t('riderHome.waveAccepted').replace('{n}', String(ok)), icon: 'none' });
            uni.redirectTo({ url: '/pkg-rider/pages/rider-delivering' });
        } else {
            uni.showToast({ title: String(firstErr).slice(0, 40), icon: 'none' });
        }
    } finally {
        ownedGrabbing.value = false;
        await refresh();
    }
}

/* ===== 接力预约（P0）：接预约 → 货到自动指派 → 导航/取货 ===== */
/** ETA 展示为 HH:mm；缺失时回退「--」 */
function etaText(t: any) {
    return t.etaAt ? fmtUser(t.etaAt, 'hm') : '--';
}

/** 预约剩余有效时间（分钟），过期后由后端释放并回大厅 */
function expireText(t: any) {
    if (!t.expiresAt) return '';
    const mins = Math.max(0, Math.ceil((new Date(t.expiresAt).getTime() - Date.now()) / 60_000));
    return locale.t('riderHome.relayExpire').replace('{n}', String(mins));
}

async function reserve(t: any) {
    if (relayBusy.value) return;
    relayBusy.value = String(t.id);
    try {
        const res = await reserveRelay(t.id, t.channelToken);
        if (res?.ok === false) {
            uni.showToast({ title: String(res.message || locale.t('riderHome.relayFail')).slice(0, 40), icon: 'none' });
        } else {
            // 面对面交接：预约成功后明确交接点与取货方式，避免货到后不知道找谁要码
            uni.showModal({
                title: locale.t('riderHome.relayReserved'),
                content: locale.t('riderHome.relayReservedTip')
                    .replace('{p}', t.handoverPointName || locale.t('riderHome.handoverPoint'))
                    .replace('{t}', etaText(t)),
                showCancel: false,
            });
        }
        await refresh();
    } catch (e: any) {
        const msg: string = e?.response?.errors?.[0]?.message || e?.message || locale.t('riderHome.relayFail');
        uni.showToast({ title: msg.slice(0, 40), icon: 'none' });
        await refresh();
    } finally {
        relayBusy.value = '';
    }
}

async function release(t: any) {
    try {
        await releaseRelay(t.id, t.channelToken);
        await refresh();
    } catch (e: any) {
        const msg: string = e?.response?.errors?.[0]?.message || e?.message || locale.t('riderHome.relayFail');
        uni.showToast({ title: msg.slice(0, 40), icon: 'none' });
    }
}

/** 导航到交接点；货已到时直接进入任务页取货（交接码在该页展示） */
async function openHandover(t: any) {
    if (t.arrived) {
        uni.redirectTo({ url: '/pkg-rider/pages/rider-delivering' });
        return;
    }
    const point = toPoint({
        lat: t.handoverPointLat,
        lng: t.handoverPointLng,
        name: t.handoverPointName || locale.t('riderHome.handoverPoint'),
        address: t.handoverPointAddress,
    });
    if (!point) {
        uni.showToast({ title: locale.t('riderDelivering.navHandoverMissing'), icon: 'none' });
        return;
    }
    const ok = await executeNavPlan(planNav(detectNavEnv(), point, { key: getNavKey(), origin: await hallOrigin() }));
    if (!ok) uni.showToast({ title: locale.t('riderDelivering.navNoAddr'), icon: 'none' });
}

/** 接单大厅导航起点：走导航模块五级兜底（大厅无订单坐标，只依赖本机定位/缓存），取不到由地图自行定位 */
async function hallOrigin(): Promise<NavPoint | null> {
    const h5 = isH5Runtime();
    const { point } = await locateRider({ timeoutMs: h5 ? 12000 : 4000, budgetMs: h5 ? 13000 : 8000 });
    return point ? { lat: point.lat, lng: point.lng, name: locale.t('riderDelivering.navOrigin') } : null;
}

/* ===== P3-3 批量接单：勾选多单一次提交（同渠道 ≤10，逐单结果独立） ===== */
const PICK_LIMIT = 10;

function togglePick(t: any) {
    if (grabbing.value || batching.value || takenIds.value.has(t.id)) return;
    const next = new Set(picked.value);
    if (next.has(t.id)) next.delete(t.id);
    else {
        if (next.size >= PICK_LIMIT) {
            uni.showToast({ title: locale.t('riderHome.pickLimit').replace('{n}', String(PICK_LIMIT)), icon: 'none' });
            return;
        }
        next.add(t.id);
    }
    picked.value = next;
}

function clearPicked() { picked.value = new Set(); }

async function grabBatch() {
    const chosen = tasks.value.filter((t: any) => picked.value.has(t.id) && !takenIds.value.has(t.id));
    if (!chosen.length) return;
    batching.value = true;
    let okCount = 0;
    let failMsg = '';
    try {
        // 按渠道分组：抢单按 ctx 渠道校验班次/配置，必须带各自渠道 token 逐渠道提交
        const groups = new Map<string, any[]>();
        for (const t of chosen) {
            const key = t.channelToken ?? '';
            groups.set(key, [...(groups.get(key) ?? []), t]);
        }
        for (const [token, list] of groups) {
            for (let i = 0; i < list.length; i += PICK_LIMIT) {
                const chunk = list.slice(i, i + PICK_LIMIT);
                const res = await grabOrders(chunk.map((t: any) => t.id), token);
                for (const r of res) {
                    if (r.ok) { okCount += 1; continue; }
                    const msg = r.message || locale.t('riderHome.grabFail');
                    if (msg.includes('已被抢')) takenIds.value.add(r.orderId);
                    failMsg = failMsg || msg;
                }
            }
        }
    } catch (e: any) {
        failMsg = e?.response?.errors?.[0]?.message || e?.message || locale.t('riderHome.grabFail');
    } finally {
        batching.value = false;
    }
    clearPicked();
    await refresh();
    if (okCount > 0) {
        const failed = chosen.length - okCount;
        uni.showToast({
            title: failed
                ? locale.t('riderHome.batchPartial').replace('{n}', String(okCount)).replace('{m}', String(failed))
                : locale.t('riderHome.batchDone').replace('{n}', String(okCount)),
            icon: 'none',
        });
        // 已接到单 → 进在途页；未成功的单继续留在大厅（勾选已清空，可重新挑选）
        setTimeout(() => uni.redirectTo({ url: '/pkg-rider/pages/rider-delivering' }), 600);
    } else if (failMsg) {
        uni.showToast({ title: failMsg.slice(0, 40), icon: 'none' });
    }
}

async function toggleOnline() {
    // 合规失效时后端会拒绝上线，前端提前拦截并给出明确原因
    if (!on.value && compLevel.value === 'blocked') {
        return uni.showToast({ title: locale.t('riderHome.compTip_blocked'), icon: 'none' });
    }
    on.value = !on.value;
    try {
        await riderOnline(on.value);
        if (on.value) await refresh();
    } catch {
        on.value = !on.value;
        uni.showToast({ title: locale.t('riderHome.opFail'), icon: 'none' });
    }
}

async function grab(t: any) {
    grabbing.value = true;   // 乐观锁 UI：立即置灰（spec §6.1.2）
    try {
        await grabOrder(t.id, t.channelToken);   // 成功返回订单（带来源渠道 token 抢单）
        uni.redirectTo({ url: '/pkg-rider/pages/rider-delivering' });
    } catch (e: any) {
        const msg: string = e?.response?.errors?.[0]?.message || e?.message || locale.t('riderHome.grabFail');
        // includes 匹配的是后端中文错误消息原文，不随语言切换
        if (msg.includes('已被抢')) {
            takenIds.value.add(t.id);
            uni.showToast({ title: locale.t('riderHome.grabTaken'), icon: 'none' });
        } else if (msg.includes('不能抢自己')) {
            uni.showToast({ title: locale.t('riderHome.grabSelf'), icon: 'none' });
        } else {
            uni.showToast({ title: msg.slice(0, 40), icon: 'none' });
        }
        await refresh();
    } finally { grabbing.value = false; }
}
</script>

<style scoped lang="scss">
.hall { padding: 24rpx; }
.topbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24rpx; }
.online { display: flex; align-items: center; gap: 12rpx; background: $surface; padding: 12rpx 28rpx; border-radius: 999rpx; font-size: 26rpx; }
.online .dot { width: 16rpx; height: 16rpx; border-radius: 999rpx; background: #ccc; }
.online.on .dot { background: #1dc981; }
.credit { font-size: 26rpx; color: $text-muted; }
/* 信用分不足横幅：暖色提示，不与报错红混用（在途任务仍可继续） */
.credit-warn {
    margin: 0 24rpx 16rpx;
    padding: 16rpx 20rpx;
    border-radius: 12rpx;
    background: #fff7e6;
    border: 1rpx solid #ffd591;
    font-size: 24rpx;
    color: #ad6800;
    line-height: 1.5;
}
/* 审核通过后的身份认证 / 健康 / 保险信息 */
.cert-card { background: $surface; border-radius: $radius-card; padding: 20rpx 24rpx; margin-bottom: 24rpx;
    .cert-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10rpx; }
    .cert-title { font-size: 26rpx; font-weight: 600; color: $text; }
    .role-tags { display: flex; gap: 10rpx; flex-wrap: wrap; }
    .role-tag { font-size: 22rpx; padding: 4rpx 16rpx; border-radius: 999rpx; background: rgba(255, 102, 0, .12); color: $brand-color; }
    .cert-line { display: block; font-size: 24rpx; color: $text-muted; line-height: 1.6; margin-bottom: 8rpx; }
    .cert-row { display: flex; align-items: center; gap: 12rpx; font-size: 24rpx; margin-top: 6rpx;
        .cert-key { color: $text-muted; min-width: 150rpx; }
        .cert-val { font-weight: 600; }
        .cert-exp { font-size: 22rpx; color: $text-muted; } }
    .cs-ok { color: #16a34a; }
    .cs-expiring, .cs-pending { color: #b45309; }
    .cs-expired, .cs-failed { color: #b91c1c; }
    .cs-missing { color: #8a919c; } }
/* 接单方式说明（自营单 / 一键接单 / 接力单 + 注意事项） */
.guide { background: $surface; border-radius: $radius-card; padding: 20rpx 24rpx; margin-bottom: 24rpx;
    .guide-head { display: flex; align-items: center; justify-content: space-between; }
    .guide-title { font-size: 26rpx; font-weight: 600; color: $text; }
    .guide-toggle { font-size: 22rpx; color: $brand-color; }
    .guide-body { margin-top: 12rpx; display: flex; flex-direction: column; gap: 14rpx; }
    .guide-item { display: flex; flex-direction: column; gap: 4rpx; }
    .guide-h { font-size: 24rpx; font-weight: 600; color: $text; }
    .guide-p { font-size: 22rpx; color: $text-muted; line-height: 1.6; } }
/* P2-5 合规提醒（健康证/保险/背调异常） */
.comp-warn { display: flex; flex-direction: column; gap: 6rpx; padding: 20rpx 24rpx; border-radius: $radius-card; margin-bottom: 24rpx;
    .cw-t { font-size: 26rpx; font-weight: 600; }
    .cw-d { font-size: 22rpx; opacity: .85; line-height: 1.6; }
    &.cw-blocked { background: #fdeaea; .cw-t { color: #b91c1c; } .cw-d { color: #b91c1c; } }
    &.cw-expiring { background: #fdf3e0; .cw-t { color: #b45309; } .cw-d { color: #b45309; } }
    &.cw-pending { background: #f0f1f4; .cw-t { color: #6b7280; } .cw-d { color: #6b7280; } } }
/* 评分 + 班次/申诉快捷入口 */
.quick { display: flex; justify-content: space-between; align-items: center; gap: 16rpx; margin-bottom: 24rpx; }
.rating { font-size: 24rpx; color: #f59e0b; }
.quick-links { display: flex; gap: 12rpx; }
.qlink { font-size: 22rpx; color: $text-muted; background: $surface; border-radius: 999rpx; padding: 8rpx 20rpx; }
/* 我的评价（P3-3）：逐条评分/标签/留言 */
.reviews { background: $surface; border-radius: $radius-card; padding: 20rpx 24rpx; margin-bottom: 24rpx; }
.rv-title { display: block; font-size: 26rpx; font-weight: 600; color: $text; margin-bottom: 12rpx; }
.rv { padding-top: 16rpx; border-top: 1rpx solid rgba(0, 0, 0, .06); }
.rv:first-of-type { border-top: none; padding-top: 0; }
.rv-head { display: flex; justify-content: space-between; align-items: center; }
.rv-stars { font-size: 24rpx; color: #f59e0b; letter-spacing: 2rpx; }
.rv-stars-off { color: rgba(0, 0, 0, .12); }
.rv-time { font-size: 22rpx; color: $text-muted; }
.rv-tags { display: block; font-size: 22rpx; color: #0a8f4d; margin-top: 8rpx; }
.rv-comment { display: block; font-size: 24rpx; color: $text; margin-top: 6rpx; line-height: 1.6; }
/* 江湖入口（拾光传信者）：水墨风卡片，与订单列表区隔 */
.jh-entry {
    display: flex; align-items: center; margin-bottom: 24rpx; padding: 24rpx; border-radius: $radius-card;
    background: linear-gradient(140deg, #2a2621 0%, #1f1b16 55%, #3a2a20 100%);
}
.jh-ic {
    width: 72rpx; height: 72rpx; border-radius: 20rpx; margin-right: 20rpx; flex-shrink: 0;
    background: linear-gradient(150deg, #e3c877, #c8a24a 45%, #9c7830);
    color: #402c06; font-size: 34rpx; font-weight: 700; text-align: center; line-height: 72rpx;
}
.jh-b { flex: 1; display: flex; flex-direction: column; }
.jh-h { font-size: 30rpx; font-weight: 700; color: #f2ece1; }
.jh-p { font-size: 22rpx; color: #cfc7b8; margin-top: 8rpx; line-height: 1.6; }
.jh-go { font-size: 24rpx; color: #e3c877; }
/* 自营任务池（接单后本人取货送达） */
.relay-block { margin-bottom: 24rpx; }
.relay-eta { display: block; font-size: 24rpx; color: $text-muted; margin-bottom: 8rpx; }
.relay-arrived { color: $brand-color; font-weight: 600; }
.relay-tip { display: block; font-size: 24rpx; color: #0a8f4d; margin-bottom: 8rpx; line-height: 1.5; }
.relay-addr { color: $text-muted; }
.relay-actions { display: flex; align-items: center; gap: 16rpx; }
.relay-release { font-size: 24rpx; color: $text-muted; text-decoration: underline; }
.owned-block { margin-bottom: 24rpx; }
.owned-head { display: flex; flex-direction: column; gap: 6rpx; margin-bottom: 16rpx; }
.owned-title { font-size: 30rpx; font-weight: 700; color: $text; }
.owned-desc { font-size: 22rpx; color: $text-muted; line-height: 1.6; }
.owned-task { margin-bottom: 16rpx; border-color: rgba(124, 58, 237, .35); }
/* 双角色门禁提示：自营单未送达交接点前，接力单暂不开放 */
.own-first { display: flex; flex-direction: column; gap: 6rpx; padding: 20rpx 24rpx; border-radius: $radius-card;
    margin-bottom: 24rpx; background: #eef4ff; border: 1rpx solid #c7d9ff;
    .of-t { font-size: 26rpx; font-weight: 600; color: #1d4ed8; }
    .of-p { font-size: 22rpx; color: #1e40af; line-height: 1.6; } }
/* 自营池为空：一行灰字说明，不用空白占位 */
.owned-empty { padding: 20rpx 24rpx; border-radius: $radius-card; background: $surface; margin-bottom: 24rpx;
    .oe-t { font-size: 24rpx; color: $text-muted; } }
.hint { text-align: center; color: $text-muted; font-size: 26rpx; margin-top: 120rpx; }
.load-err { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin-top: 24rpx; padding: 20rpx 24rpx; border-radius: $radius-card; background: #fdf3e0; }
.le-txt { flex: 1; font-size: 24rpx; color: #b45309; }
.le-retry { font-size: 24rpx; color: $brand-color; font-weight: 600; padding: 4rpx 8rpx; }
.tasks { display: flex; flex-direction: column; gap: 20rpx; }
.task { background: $surface; border-radius: $radius-card; padding: 24rpx; border: 2rpx solid transparent; }
/* 进行中任务入口：置顶且用品牌绿描边，提醒骑手先处理已接单任务 */
.active-task { margin-top: 24rpx; border-color: rgba(10, 143, 77, .5); background: rgba(10, 143, 77, .04); }
.active-head { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.active-title { font-size: 30rpx; font-weight: 700; color: #0a8f4d; }
.active-go { font-size: 26rpx; color: #0a8f4d; }
.active-sum { display: block; margin-top: 8rpx; font-size: 24rpx; color: $text-muted; }
.task.taken { opacity: .45; }
.task.sel { border-color: $brand-color; background: rgba(255, 102, 0, .04); }
.task-head { display: flex; align-items: center; gap: 12rpx; margin-bottom: 8rpx; }
/* P3-3 勾选圆点：点卡片任意位置切换，按钮上的 @tap.stop 不触发选择 */
.pick { width: 36rpx; height: 36rpx; border-radius: 999rpx; border: 2rpx solid #ccc; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center; font-size: 22rpx; color: #fff; }
.pick.on { background: $brand-color; border-color: $brand-color; }
.order-code { flex: 1; font-size: 26rpx; color: $text-muted; }
.urgent { margin-left: 12rpx; color: #e02020; font-size: 22rpx; background: #ffece8; padding: 2rpx 12rpx; border-radius: 999rpx; }
.route-tag { margin-left: 12rpx; color: #0a8f4d; font-size: 22rpx; background: rgba(29, 201, 129, .12); padding: 2rpx 12rpx; border-radius: 999rpx; }
.fee { font-size: 34rpx; font-weight: 700; color: $brand-color; }
.task-addr { display: block; font-size: 30rpx; font-weight: 600; color: $text; margin-bottom: 6rpx; }
/* 商品摘要：接单前核对商品名称与件数（过长省略，不撑破卡片） */
.task-items { display: block; font-size: 24rpx; color: $text-muted; margin-bottom: 6rpx;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.task-handover { display: block; font-size: 24rpx; color: $brand-color; margin-bottom: 6rpx; }
.task-route { display: block; font-size: 24rpx; color: $text-muted; margin-bottom: 20rpx; }
.grab { background: $brand-color; color: #fff; border-radius: 999rpx; font-size: 30rpx; }
.grab[disabled] { opacity: .5; }
/* P3-3 批量接单底栏：有勾选才出现，避开底部安全区 */
.batchbar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20;
    display: flex; align-items: center; gap: 16rpx; padding: 20rpx 24rpx calc(20rpx + env(safe-area-inset-bottom));
    background: $surface; box-shadow: 0 -4rpx 20rpx rgba(0, 0, 0, .08); }
.bb-count { font-size: 26rpx; color: $text; font-weight: 600; }
.bb-clear { font-size: 24rpx; color: $text-muted; }
.bb-go { flex: 1; margin: 0; background: $brand-color; color: #fff; border-radius: 999rpx; font-size: 28rpx; }
.bb-go[disabled] { opacity: .5; }
</style>

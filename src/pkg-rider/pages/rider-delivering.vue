<template>
    <view class="delivering">
        <!-- 加载失败要和“成功但为空”区分：失败时保留旧列表并明确提示 -->
        <view class="load-err" v-if="loadError">
            <text class="le-txt">{{ loadError }}</text>
            <text class="le-retry" @tap="refresh">{{ $t('riderDelivering.retry') }}</text>
        </view>
        <!-- 第一段送达交接点后：出示 4 位交接码，第二段骑手当面核对后取货（交付后订单离开任务列表，故本地缓存展示） -->
        <view v-if="pendingHandovers.length" class="task-card handover-card">
            <view class="ghead">
                <text class="gname">{{ $t('riderDelivering.pendingHandoverTitle') }}</text>
                <text class="gbadge">{{ pendingHandovers.length }}</text>
            </view>
            <text class="gmeta">{{ $t('riderDelivering.pendingHandoverTip') }}</text>
            <view v-for="h in pendingHandovers" :key="h.orderId" class="ho-item">
                <view class="ho-top">
                    <text class="ho-order">#{{ h.orderCode }}</text>
                    <text class="ho-point">{{ h.point || $t('riderDelivering.handoverPoint') }}</text>
                </view>
                <text class="ho-slot" v-if="h.slot">{{ $t('riderDelivering.handoverSlotLabel').replace('{s}', h.slot) }}</text>
                <text class="ho-to" v-if="h.building">{{ $t('riderDelivering.pendingHandoverTo').replace('{b}', h.building) }}</text>
                <text class="ho-code">{{ h.code }}</text>
                <text class="ho-valid" :class="{ expired: handoverExpired(h) }">{{ handoverValidText(h) }}</text>
                <view class="code-ops">
                    <button class="act small" @tap="copyHandover(h)">{{ $t('riderDelivering.handoverCopy') }}</button>
                    <button class="act ghost small" @tap="dismissHandover(h)">{{ $t('riderDelivering.handoverClose') }}</button>
                </view>
            </view>
        </view>

        <EmptyState v-if="!loadError && !loading && !activeOrders.length && !recentDone.length && !pendingHandovers.length" :text="$t('riderDelivering.empty')" />

        <!-- 全部送达后的完成态：任务接口会继续返回已送达单，activeOrders 为空时若只按 tasks 判空会整页空白 -->
        <view v-if="!loadError && !loading && !activeOrders.length && recentDone.length" class="task-card done-card">
            <text class="done-hd">✓ {{ $t('riderDelivering.allDoneTitle') }}</text>
            <text class="gmeta">{{ $t('riderDelivering.allDoneSum').replace('{n}', String(recentDone.length)).replace('{m}', fmt(doneSum)) }}</text>
            <view v-for="o in recentDone" :key="'done-' + o.id" class="done-row">
                <text class="code">#{{ o.code }}<text v-if="o.customFields?.campusZone" class="done-zone"> · {{ o.customFields.campusZone }}</text></text>
                <text class="done-amt">+¥{{ fmt(o.customFields?.riderEarning ?? 0) }}</text>
            </view>
            <view class="code-ops">
                <button class="act" @tap="goHall">{{ $t('riderDelivering.backHall') }}</button>
                <button class="act ghost" @tap="goWallet">{{ $t('riderDelivering.viewWallet') }}</button>
            </view>
        </view>

        <!-- plan 3.3 路线任务组卡（方案 A）：同 routeGroupId ≥2 单聚合为一张组卡 -->
        <view v-for="g in groups" :key="g.gid" class="task-card group">
            <view class="ghead">
                <text class="gname">📍 {{ g.orders[0].customFields?.campusZone || '' }} {{ buildingName(g.orders[0]) }}</text>
                <text class="gbadge">{{ $t('riderDelivering.groupBadge').replace('{n}', String(g.orders.length)) }}</text>
            </view>
            <text class="gmeta">
                {{ $t('riderDelivering.expect').replace('{t}', g.orders[0].customFields?.deliverySlotText || $t('riderDelivering.asap')) }}
                <template v-if="deliveredCount(g)"> · {{ $t('riderDelivering.deliveredProgress').replace('{a}', String(deliveredCount(g))).replace('{b}', String(g.orders.length)) }}</template>
            </text>
            <text class="handover" v-if="relayOrder(g.orders[0]) && g.orders[0].customFields?.handoverPointName">
                {{ $t('riderDelivering.handoverPoint') }}：{{ g.orders[0].customFields?.handoverPointName }}
            </text>
            <text class="handover-addr" v-if="relayOrder(g.orders[0]) && g.orders[0].customFields?.handoverPointAddress">📍 {{ g.orders[0].customFields?.handoverPointAddress }}</text>
            <text class="gmeta warn" v-if="groupUrged(g)">{{ $t('riderDelivering.urgedGroup') }}</text>
            <!-- 整组导航：按多单路线导航到当前站（先取后送），首次点按自动规划该组 -->
            <button v-if="groupNavOrder(g)" class="act ghost small gnavbtn" :disabled="routeBusy" @tap="navGroupRoute(g)">
                {{ groupNavLabel(g) }}
            </button>
            <!-- 多单路线：后端按先取后送排序，逐段导航 -->
            <button class="act ghost small gnavbtn" :disabled="routeBusy" @tap="openRoute(g)">
                {{ $t('riderDelivering.routePlanBtn') }}
            </button>

            <!-- 子单行：点行展开单子单操作，点圆圈勾选（仅配送中） -->
            <view v-for="o in g.orders" :key="o.id" class="subwrap">
                <view class="sub" @tap="toggleRow(o)">
                    <view
                        class="ck" :class="{ on: checked.has(String(o.id)) }"
                        v-if="o.customFields?.deliveryStatus === 'in_progress'"
                        @tap.stop="toggleCheck(o)"
                    >✓</view>
                    <view class="sub-info">
                        <view class="sub-top">
                            <text class="code">#{{ o.code }}<text v-if="isOwned(o)" class="owned-tag">{{ $t('riderDelivering.ownedTask') }}</text> · {{ ['R1', 'R2'].includes(o.customFields?.fulfillmentRoute ?? '') ? $t('riderDelivering.relay') : $t('riderDelivering.direct') }}</text>
                            <text class="amt" v-if="o.customFields?.deliveryStatus === 'delivered'">¥{{ fmt(o.customFields?.riderEarning ?? 0) }}</text>
                        </view>
                        <text class="sub-st">{{ statusLabel(o) }}<text v-if="relayOrder(o) && o.customFields?.handoverSlot"> · {{ $t('riderDelivering.handoverSlotLabel').replace('{s}', o.customFields.handoverSlot) }}</text></text>
                        <text class="sub-items" v-if="o.campusItemSummary">{{ itemsText(o) }}</text>
                    </view>
                </view>
                <!-- 单子单操作行 -->
                <view class="rowops" v-if="expanded === String(o.id)">
                    <!-- 已送达子单不再展示导航（后端仅允许 assigned/in_progress 导航） -->
                    <button v-if="['assigned', 'in_progress'].includes(o.customFields?.deliveryStatus)" class="act ghost small" @tap="openNav(o)">{{ navLabel(o) }}</button>
                    <button class="act ghost small" @tap="contactCustomer(o)">{{ $t('riderDelivering.contactCustomer') }}</button>
                    <block v-if="o.customFields?.deliveryStatus === 'assigned'">
                        <button class="act ghost small" @tap="begin(o)">{{ $t('riderDelivering.startPick') }}</button>
                        <button v-if="needsCode(o)" class="act ghost small" @tap="refreshHandoverCode(o)">{{ $t('riderDelivering.codeRefresh') }}</button>
                        <button class="act ghost small" @tap="transfer(o, false)">{{ $t('riderDelivering.transfer') }}</button>
                        <button class="act ghost small" @tap="reject(o)">{{ $t('riderDelivering.reject') }}</button>
                    </block>
                    <block v-else-if="o.customFields?.deliveryStatus === 'in_progress'">
                        <button v-if="needsHandoverPoint(o)" class="act ghost small" @tap="ownedArrive(o)">{{ $t('riderDelivering.deliverHandover') }}</button>
                        <button v-else class="act ghost small" @tap="deliverOne(o)">{{ $t('riderDelivering.deliverOne') }}</button>
                        <button class="act ghost small" @tap="transfer(o, true)">{{ $t('riderDelivering.transferPicked') }}</button>
                    </block>
                    <button class="act ghost small" @tap="openExcPanel(o)">{{ $t('riderDelivering.excReport') }}</button>
                </view>
            </view>

            <!-- 组级主操作：整组待取货 → 批量开始；配送中 → 勾选批量送达 -->
            <button v-if="allAssigned(g)" class="act" :disabled="busy" @tap="startGroup(g)">
                {{ $t('riderDelivering.startGroup').replace('{n}', String(g.orders.length)) }}
            </button>
            <button
                v-else-if="anyInProgress(g)" class="act" :disabled="busy || !checkedCount(g)"
                @tap="deliverGroup(g)"
            >{{ checkedCount(g) ? $t('riderDelivering.deliverChecked').replace('{n}', String(checkedCount(g))) : $t('riderDelivering.deliverPickFirst') }}</button>
        </view>

        <!-- 独立任务卡（无组 / 组内剩余单）：保持原单任务交互 -->
        <view v-for="o in singles" :key="o.id" class="task-card">
            <text class="code">#{{ o.code }}<text v-if="isOwned(o)" class="owned-tag">{{ $t('riderDelivering.ownedTask') }}</text> · {{ ['R1', 'R2'].includes(o.customFields?.fulfillmentRoute ?? '') ? $t('riderDelivering.relay') : $t('riderDelivering.direct') }}</text>
            <text class="addr">📍 {{ o.customFields?.campusZone || '' }} {{ buildingName(o) }}<text v-if="o.customFields?.deliveryDetail"> · {{ o.customFields.deliveryDetail }}</text></text>
            <text class="items" v-if="o.campusItemSummary">{{ itemsText(o) }}</text>
            <!-- 第一段/直送：取货店铺地址与电话，方便到店取货与联系商家 -->
            <view v-if="!isSecondLeg(o) && (o.customFields?.storeName || o.customFields?.storeAddress || o.customFields?.storePhone)" class="store">
                <text class="store-name">{{ $t('riderDelivering.pickupStore') }}：{{ o.customFields?.storeName || '—' }}</text>
                <text class="store-addr" v-if="o.customFields?.storeAddress">📍 {{ o.customFields.storeAddress }}</text>
                <text class="store-phone" v-if="o.customFields?.storePhone" @tap="callStorePhone(o)">
                    📞 {{ $t('riderDelivering.callStore') }} {{ o.customFields.storePhone }}
                </text>
            </view>
            <text class="handover" v-if="relayOrder(o) && o.customFields?.handoverPointName">
                {{ $t('riderDelivering.handoverPoint') }}：{{ o.customFields?.handoverPointName }}
                <text v-if="o.customFields?.handoverSlot"> · {{ $t('riderDelivering.handoverSlotLabel').replace('{s}', o.customFields.handoverSlot) }}</text>
            </text>
            <text class="handover-addr" v-if="relayOrder(o) && o.customFields?.handoverPointAddress">📍 {{ o.customFields?.handoverPointAddress }}</text>
            <text class="slot" v-if="o.customFields?.deliverySlotText">{{ $t('riderDelivering.expectSlot').replace('{t}', o.customFields.deliverySlotText) }}</text>
            <text class="sla">{{ $t('riderDelivering.sla') }}</text>
            <text class="urged" v-if="o.customFields?.urged">{{ $t('riderDelivering.urged') }}</text>

            <view class="actions">
                <block v-if="o.customFields?.deliveryStatus === 'assigned'">
                    <button class="act" :disabled="busy" @tap="begin(o)">{{ $t('riderDelivering.startSingle') }}</button>
                    <button v-if="needsCode(o)" class="act ghost" :disabled="busy" @tap="refreshHandoverCode(o)">{{ $t('riderDelivering.codeRefresh') }}</button>
                    <button class="act ghost" :disabled="busy" @tap="transfer(o, false)">{{ $t('riderDelivering.transferNoPick') }}</button>
                    <button class="act ghost" :disabled="busy" @tap="reject(o)">{{ $t('riderDelivering.reject') }}</button>
                </block>
                <block v-else-if="o.customFields?.deliveryStatus === 'in_progress'">
                    <text class="picked">{{ $t('riderDelivering.picked') }}</text>
                    <button v-if="needsHandoverPoint(o)" class="act" :disabled="busy" @tap="ownedArrive(o)">{{ $t('riderDelivering.deliverHandover') }}</button>
                    <button v-else class="act" :disabled="busy" @tap="deliverOne(o)">{{ $t('riderDelivering.deliverPhoto') }}</button>
                    <button class="act ghost" :disabled="busy" @tap="transfer(o, true)">{{ $t('riderDelivering.transferPickedPhoto') }}</button>
                </block>
                <block v-else-if="o.customFields?.deliveryStatus === 'delivered'">
                    <text class="done">{{ $t('riderDelivering.doneEarn').replace('{n}', fmt(o.customFields?.riderEarning ?? 0)) }}</text>
                </block>
                <block v-else-if="o.customFields?.deliveryStatus === 'exception'">
                    <text class="exc">{{ $t('riderDelivering.excHandling') }}</text>
                </block>
            </view>

            <view class="extra" v-if="['assigned', 'in_progress'].includes(o.customFields?.deliveryStatus)">
                <button class="act ghost small" @tap="openNav(o)">{{ navLabel(o) }}</button>
                <button class="act ghost small" @tap="openFullNav(o)">{{ $t('riderDelivering.fullNav') }}</button>
                <button class="act ghost small" @tap="contactCustomer(o)">{{ $t('riderDelivering.contactCustomer') }}</button>
                <button class="act ghost small" @tap="openExcPanel(o)">{{ $t('riderDelivering.excReport') }}</button>
            </view>
        </view>

        <!-- 同交接点批量取货（P1-3）：≥2 单待取货时一次核销，逐单交接码校验 -->
        <view class="task-card" v-if="pickupGroups.length">
            <text class="gname">{{ $t('riderDelivering.batchPickTitle') }}</text>
            <view v-for="g in pickupGroups" :key="g.key" class="batch-group">
                <text class="gmeta">{{ g.channelName ? g.channelName + ' · ' : '' }}{{ g.point }}</text>
                <button class="act small" :disabled="busy" @tap="openBatchPick(g)">
                    {{ $t('riderDelivering.batchPickBtn').replace('{n}', String(g.orders.length)) }}
                </button>
            </view>
        </view>

        <!-- 批量取货交接码：逐单输入（无交接码的单自动通过） -->
        <view class="task-card" v-if="batchDialog">
            <text class="gname">{{ $t('riderDelivering.batchCodeTitle') }} · {{ batchDialog.point }}</text>
            <text class="gmeta">{{ $t('riderDelivering.codeHint') }}</text>
            <view v-for="it in batchDialog.items" :key="'b-' + it.order.id" class="batch-row">
                <text class="batch-code">#{{ it.order.code }}{{ it.order.customFields?.handoverSlot ? ' · ' + it.order.customFields.handoverSlot : '' }}</text>
                <input
                    v-if="needsCode(it.order)" class="code-input" v-model="it.code" type="number" maxlength="4"
                    :placeholder="$t('riderDelivering.codePh')"
                />
                <text v-else class="batch-nocode">{{ $t('riderDelivering.batchNoCode') }}</text>
            </view>
            <view class="code-ops">
                <button class="act" :disabled="batchBusy" @tap="confirmBatchPick">{{ $t('riderDelivering.batchConfirm') }}</button>
                <button class="act ghost" @tap="cancelBatchPick">{{ $t('riderDelivering.codeCancel') }}</button>
            </view>
        </view>

        <!-- 取餐码校验（两段接力防丢餐）：开始取货前输入交接点给出的 4 位码 -->
        <view class="task-card" v-if="codeDialog">
            <text class="gname">{{ $t('riderDelivering.codeTitle') }} · #{{ codeDialog.order.code }}</text>
            <text class="gmeta">{{ $t('riderDelivering.codeHint') }}</text>
            <input
                class="code-input" v-model="codeDialog.value" type="number" maxlength="4"
                :placeholder="$t('riderDelivering.codePh')"
            />
            <view class="code-ops">
                <button class="act" @tap="confirmCode">{{ $t('riderDelivering.codeConfirm') }}</button>
                <button class="act ghost" @tap="cancelCode">{{ $t('riderDelivering.codeCancel') }}</button>
            </view>
        </view>

        <!-- 货到付款实收金额（送达前必填）：金额按元输入，提交转分 -->
        <view class="task-card" v-if="cashDialog">
            <text class="gname">{{ $t('riderDelivering.cashTitle') }} · #{{ cashDialog.order.code }}</text>
            <text class="gmeta">{{ $t('riderDelivering.cashHint').replace('{n}', fmt(cashDialog.expected)) }}</text>
            <input
                class="code-input cash-input" v-model="cashDialog.value" type="digit"
                :placeholder="$t('riderDelivering.cashPh')"
            />
            <view class="code-ops">
                <button class="act" @tap="confirmCash">{{ $t('riderDelivering.cashConfirm') }}</button>
                <button class="act ghost" @tap="cancelCash">{{ $t('riderDelivering.cashCancel') }}</button>
            </view>
        </view>

        <!-- 异常上报面板（目标单 excTarget：独立卡按钮或组内子单行进入） -->
        <view class="task-card" v-if="excPanelOpen && excTarget">
            <view class="exc-chips">
                <view
                    v-for="t in excTypes" :key="t.key"
                    class="chip" :class="{ on: excType === t.key }"
                    @tap="excType = t.key"
                >{{ t.label }}</view>
            </view>
            <textarea class="exc-note" v-model="excNote" :placeholder="$t('riderDelivering.excNotePh')" />
            <view class="exc-photos">
                <view class="shot" v-for="(p, i) in excPhotos" :key="i">
                    <image :src="p" mode="aspectFill" @tap="previewExcPhoto(i)" />
                    <text class="del" @tap="excPhotos.splice(i, 1)">×</text>
                </view>
                <view class="shot add" v-if="excPhotos.length < 3" @tap="addExcPhoto">{{ $t('riderDelivering.excAddPhoto') }}</view>
            </view>
            <button class="act" :disabled="excSubmitting" @tap="submitException">{{ $t('riderDelivering.excSubmit') }}</button>
        </view>

        <!-- 多单路线（先取后送）：停靠点顺序 + 逐段导航，操作后按状态自动重算 -->
        <view class="task-card" v-if="routeOpen">
            <view class="ghead">
                <text class="gname">{{ $t('riderDelivering.routePlanTitle') }}</text>
                <text class="gbadge" v-if="routePlan?.stops?.length">
                    {{ $t('riderDelivering.routePlanSummary')
                        .replace('{n}', String(routePlan.stops.length))
                        .replace('{m}', String(routePlan.estMinutes)) }}
                </text>
            </view>
            <text class="gmeta" v-if="routePlan?.skipped?.length">
                {{ $t('riderDelivering.routePlanSkip')
                    .replace('{n}', String(routePlan.skipped.length))
                    .replace('{r}', routeSkippedText) }}
            </text>
            <text class="gmeta" v-if="!routePlan?.stops?.length">{{ $t('riderDelivering.routePlanEmpty') }}</text>
            <view
                v-for="s in routePlan?.stops || []" :key="s.seq"
                class="route-stop" :class="{ current: s.seq - 1 === routeIdx }"
                @tap="navRouteStop(s)"
            >
                <text class="route-seq">{{ s.seq }}</text>
                <view class="route-info">
                    <text class="route-name">{{ s.name }}</text>
                    <view class="route-ops">
                        <text
                            v-for="(op, i) in s.ops" :key="i"
                            class="route-op" :class="op.kind"
                        >{{ op.kind === 'pickup' ? $t('riderDelivering.routePlanPickup') : $t('riderDelivering.routePlanDropoff') }} #{{ op.orderCode }}</text>
                    </view>
                    <text class="route-eta">{{ $t('riderDelivering.routePlanEta').replace('{t}', String(s.etaMin)) }}</text>
                    <text class="route-late" v-if="s.lateMin > 0">{{ $t('riderDelivering.routePlanLate').replace('{m}', String(s.lateMin)) }}</text>
                </view>
                <text class="route-go">🧭</text>
            </view>
            <view class="code-ops" v-if="routePlan?.stops?.length">
                <button class="act" :disabled="routeBusy" @tap="navRouteStop(currentRouteStop())">{{ $t('riderDelivering.routePlanNext') }}</button>
                <button class="act ghost" :disabled="trackBusy" @tap="openTrack">{{ $t('riderDelivering.routeTrackBtn') }}</button>
                <button class="act ghost" @tap="closeRoute">{{ $t('riderDelivering.routePlanClose') }}</button>
            </view>
        </view>

        <!-- 全程路线：多站折线 + 按序编号站点；腾讯骑行按段拼接，失败回退直线连线 -->
        <view class="track-mask" v-if="trackOpen">
            <map
                v-if="trackView && hasMapKey"
                class="track-map"
                :latitude="trackView.lat"
                :longitude="trackView.lng"
                :scale="trackView.scale"
                :markers="trackMarkers"
                :polyline="trackPolyline"
                :show-location="true"
            />
            <view v-else class="track-empty">
                {{ hasMapKey ? $t('riderDelivering.routeTrackEmpty') : $t('riderDelivering.routeTrackNoKey') }}
            </view>
            <view class="track-bar">
                <text class="track-src">{{ trackSource === 'tencent' ? $t('riderDelivering.routeTrackRoad') : $t('riderDelivering.routeTrackStraight') }}</text>
                <button v-if="routePlan?.stops?.length" class="act small" @tap="navRouteStop(currentRouteStop())">{{ $t('riderDelivering.routePlanNext') }}</button>
                <button class="act ghost small" @tap="closeTrack">{{ $t('riderDelivering.routePlanClose') }}</button>
            </view>
        </view>
    </view>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { fetchMyTasks, fetchBuildingMap } from '../../api/queries/hall';
import { riderCustomerContact } from '../../api/queries/rider';
import { startTask, batchStartTasks, deliverTask, reportException, transferTask, rejectAssignment, resendHandoverCode, ownedArrivedTask, fetchCodInfo } from '../../api/queries/task-actions';
import { riderReportLocation } from '../../api/mutations/campus';
import { fetchRiderNav, fetchRiderRoutePlan, fetchRiderRouteTrack } from '../../api/queries/support';
import { uploadCustomerAsset } from '../../api/mutations/upload';
import { useAuthStore } from '../../stores/auth';
import { useLocaleStore } from '../../stores/locale';
import { classifyLoadError } from '../../utils/load-error';
import { forwardGeocode } from '../../utils/geo';
import { groupPickupOrders, needsPickupPhoto as needsPickupPhotoOfCf } from '../../utils/relay';
// 导航/定位统一走独立模块：页面不直接调 uni.getLocation / 不开地图链接
import {
    createLocationReporter,
    detectNavEnv,
    executeCallAction,
    executeNavPlan,
    getNavKey,
    isRouteUsable,
    isValidLatLng,
    locateRider,
    normalizePhone,
    pickCurrentRouteStop,
    pickGroupNavOrder,
    pickGroupNavTarget,
    planCall,
    planFullNav,
    planNav,
    primeLocation,
    isH5Runtime,
    promptLocationSetting,
    resolveNavAnchor,
    toPoint,
    trackMapView,
    type NavPoint,
} from '../../modules/nav';
import EmptyState from '../../components/EmptyState.vue';

const auth = useAuthStore();
const locale = useLocaleStore();
const tasks = ref<any[]>([]);   // plan 3.3：多任务列表（原单任务 ref task 改为列表）
const loading = ref(true);
const loadError = ref('');
const buildingMap = ref<Record<string, string>>({});
const checked = ref(new Set<string>());   // 组内勾选待送达子单（order id）
const expanded = ref<string | null>();    // 展开单子单操作行的 order id
const busy = ref(false);
let timer: any = null;

const status = (o: any) => o.customFields?.deliveryStatus ?? '';

/** 自营单（骑手端自营任务）：owned_dispatched 阶段由本骑手取货并送达 */
const isOwned = (o: any) => o.customFields?.hallStatus === 'owned_dispatched';
/** 自营 R1/R2：送到校园交接点即完成本段（不直达学生，无需送达照片） */
const needsHandoverPoint = (o: any) => isOwned(o) && ['R1', 'R2'].includes(o.customFields?.fulfillmentRoute ?? '');
/** 接力单（R1/R2）：第一段送达交接点，第二段从交接点取货 */
const relayOrder = (o: any) => ['R1', 'R2'].includes(String(o.customFields?.fulfillmentRoute ?? ''));
/** 第二段（接力单已被抢/已交接）：取货点是校园交接点，不展示商家取货信息 */
const isSecondLeg = (o: any) => relayOrder(o) && ['grabbed', 'delivered'].includes(String(o.customFields?.hallStatus ?? ''));

/** 商品摘要 + 件数：取货/送达前核对商品 */
function itemsText(o: any) {
    const summary = String(o?.campusItemSummary ?? '');
    const count = Number(o?.campusItemCount ?? 0);
    if (!summary) return '';
    return count > 0 ? `${summary} · ${locale.t('riderDelivering.itemCount').replace('{n}', String(count))}` : summary;
}

/** 拨打取货店铺电话（商家公开电话，非顾客隐私号）：桌面等无拨号能力时复制号码 */
async function callStorePhone(o: any) {
    const phone = normalizePhone(String(o?.customFields?.storePhone ?? ''));
    if (!phone) return;
    const ok = await executeCallAction({ kind: 'call' }, phone);
    if (!ok) {
        await executeCallAction({ kind: 'copy', text: phone }, phone);
        uni.showToast({ title: locale.t('riderDelivering.contactCopied'), icon: 'none' });
    }
}

const ACTIVE = ['assigned', 'in_progress', 'exception'];

/** 活动任务（含所在组仍有活动单的 delivered 子单，用于组进度展示） */
const activeOrders = computed(() => {
    const active = tasks.value.filter(o => ACTIVE.includes(status(o)));
    const gids = new Set(active.map(o => o.customFields?.routeGroupId).filter(Boolean));
    return tasks.value.filter(o => ACTIVE.includes(status(o)) || gids.has(o.customFields?.routeGroupId));
});

/** 路线任务组：同 routeGroupId 且成员 ≥2（打包由后端 T1.5 完成，前端纯聚合） */
const groups = computed(() => {
    const map = new Map<string, any[]>();
    for (const o of activeOrders.value) {
        const gid = o.customFields?.routeGroupId;
        if (!gid) continue;
        const arr = map.get(gid) ?? [];
        arr.push(o);
        map.set(gid, arr);
    }
    return [...map.entries()]
        .filter(([, arr]) => arr.length >= 2)
        .map(([gid, orders]) => ({ gid, orders }));
});

const groupedIds = computed(() => new Set(groups.value.flatMap(g => g.orders.map(o => String(o.id)))));
const singles = computed(() => activeOrders.value.filter(o => !groupedIds.value.has(String(o.id))));

/** 已完成任务（最新 5 单）：全部送达后用于填充完成态，避免整页空白 */
const recentDone = computed(() => tasks.value
    .filter(o => status(o) === 'delivered')
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
    .slice(0, 5));
const doneSum = computed(() => recentDone.value.reduce((s, o) => s + Number(o.customFields?.riderEarning ?? 0), 0));

function goHall() {
    uni.redirectTo({ url: '/pkg-rider/pages/rider-home' });
}

function goWallet() {
    uni.navigateTo({ url: '/pkg-rider/pages/rider-wallet' });
}

// 异常上报面板（plan 3.4 补全，plan 3.3 增加目标单 excTarget 支持组内子单上报）
const EXC_TYPES = [
    { key: 'merchant_issue', labelKey: 'excMerchantIssue', statuses: ['assigned'] },
    { key: 'no_recipient', labelKey: 'excNoRecipient', statuses: ['in_progress'] },
    { key: 'food_spilled', labelKey: 'excFoodSpilled', statuses: ['in_progress'] },
    // P1-6 交接争议：丢餐/错拿（取货前后都可能发现）
    { key: 'handover_lost', labelKey: 'excHandoverLost', statuses: ['assigned', 'in_progress'] },
    { key: 'handover_wrong', labelKey: 'excHandoverWrong', statuses: ['assigned', 'in_progress'] },
    { key: 'other', labelKey: 'excOther', statuses: ['assigned', 'in_progress'] },
];
const excPanelOpen = ref(false);
const excTarget = ref<any>(null);
const excType = ref('');
const excNote = ref('');
const excPhotos = ref<string[]>([]);
const excSubmitting = ref(false);
const excTypes = computed(() => EXC_TYPES
    .filter(t => t.statuses.includes(status(excTarget.value)))
    .map(t => ({ ...t, label: locale.t(`riderDelivering.${t.labelKey}`) })));

// 多单路线（先取后送）：后端返回停靠点顺序，前端只负责逐段导航与操作后重算
const routeOpen = ref(false);
const routeBusy = ref(false);
const routePlan = ref<any>(null);
const routeIdx = ref(0);
const routeGid = ref('');
/** 上次规划时的任务状态快照：状态变化才重算，8s 轮询无变化不重复请求 */
let routeSig = '';

function routeSignature() {
    return activeOrders.value.map((o: any) => `${o.id}:${status(o)}`).sort().join(',');
}

const routeSkippedText = computed(() =>
    (routePlan.value?.skipped ?? []).map((s: any) => `#${s.orderCode} ${s.reason}`).join('；'),
);

// 全程路线（多站折线）：腾讯骑行按段拼接，失败由后端回退停靠点直线连线
let mapKeyReady = true;
// #ifdef H5
mapKeyReady = !!(window as any).__uniConfig?.qqMapKey;
// #endif
const hasMapKey = ref(mapKeyReady);
const trackOpen = ref(false);
const trackBusy = ref(false);
const trackPoints = ref<Array<{ lat: number; lng: number }>>([]);
const trackSource = ref('straight');

const trackView = computed(() => trackMapView(trackPoints.value));
const trackMarkers = computed(() => (routePlan.value?.stops ?? []).map((s: any) => ({
    id: Number(s.seq) || 0,
    latitude: Number(s.lat),
    longitude: Number(s.lng),
    iconPath: '/static/map/building.png',
    width: 26,
    height: 26,
    label: {
        content: `${s.seq}. ${s.name}`,
        color: '#ffffff',
        bgColor: '#1a1a1a',
        fontSize: 11,
        padding: 4,
        borderRadius: 4,
        anchorX: 0,
        anchorY: -28,
    },
})));
const trackPolyline = computed(() => (trackPoints.value.length >= 2 ? [{
    id: 1,
    points: trackPoints.value.map(p => ({ latitude: p.lat, longitude: p.lng })),
    color: '#1DC981',
    width: 6,
    arrowLine: false,
}] : []));

// 取餐码输入（两段接力防丢餐）：仅第一段已交接（后端生成 handoverCode）的接力单需要
const codeDialog = ref<{ order: any; value: string; resolve: (v: string | null) => void } | null>(null);

function needsCode(o: any) {
    return !!o.customFields?.handoverCode;
}

/** P1-6 交接取证：滞留升级（≥2 档）或已报异常的争议单，取货必须拍照（后端同样强制） */
function needsPickupPhoto(o: any) {
    return needsPickupPhotoOfCf(o.customFields);
}

/** Promise 化输入框：确认返回 4 位码，取消返回 null */
function promptCode(o: any): Promise<string | null> {
    return new Promise<string | null>(resolve => {
        codeDialog.value = { order: o, value: '', resolve };
    });
}

function cancelCode() {
    codeDialog.value?.resolve(null);
    codeDialog.value = null;
}

function confirmCode() {
    const d = codeDialog.value;
    if (!d) return;
    const v = String(d.value ?? '').trim();
    if (v.length !== 4) {
        uni.showToast({ title: locale.t('riderDelivering.codeRequired'), icon: 'none' });
        return;
    }
    d.resolve(v);
    codeDialog.value = null;
}

/* ===== 面对面交接：第一段送达交接点后展示 4 位交接码 =====
 * 第一段送达后订单会回大厅（deliveryStaffId 清空），从我的任务里查不到码，
 * 因此用后端 campusRiderOwnedArrived 的返回值在本地缓存；第二段骑手当面核对后取货。 */
const HANDOVER_KEY = 'rider_handover_pending_v1';
const HANDOVER_TTL_MS = 10 * 60_000;    // 与后端交接码有效期一致
const HANDOVER_KEEP_MS = 60 * 60_000;   // 本地展示保留 60 分钟，覆盖第二段步行到点取货

interface PendingHandover {
    orderId: string;
    orderCode: string;
    code: string;
    codeAt: number;
    point: string;
    slot: string;
    building: string;
    at: number;
}

const pendingHandovers = ref<PendingHandover[]>([]);

function loadPendingHandovers() {
    try {
        const raw: any = uni.getStorageSync(HANDOVER_KEY);
        let arr: any[] = [];
        if (Array.isArray(raw)) arr = raw;
        else if (typeof raw === 'string' && raw) arr = JSON.parse(raw);
        const now = Date.now();
        pendingHandovers.value = (Array.isArray(arr) ? arr : []).filter(
            p => p?.orderId && p?.code && Number(p.at) && now - Number(p.at) < HANDOVER_KEEP_MS,
        );
    } catch {
        pendingHandovers.value = [];
    }
}

function savePendingHandovers() {
    try {
        uni.setStorageSync(HANDOVER_KEY, JSON.stringify(pendingHandovers.value));
    } catch { /* 本地存储异常不阻断交接展示 */ }
}

/** 交接成功写入待出示列表：优先用接口返回的最新码，缺字段回退本地任务数据 */
function addPendingHandover(o: any, returned?: any): PendingHandover | null {
    const cf: any = returned?.customFields ?? o?.customFields ?? {};
    const code = String(cf.handoverCode ?? '');
    if (!code) return null;
    const rawAt = cf.handoverCodeAt ?? cf.handoverAt;
    let codeAt = Number(rawAt);
    if (!Number.isFinite(codeAt)) codeAt = rawAt ? Date.parse(String(rawAt)) : NaN;
    if (!Number.isFinite(codeAt)) codeAt = Date.now();
    const item: PendingHandover = {
        orderId: String(o.id),
        orderCode: String(o.code ?? ''),
        code,
        codeAt,
        point: String(cf.handoverPointName ?? o?.customFields?.handoverPointName ?? ''),
        slot: String(cf.handoverSlot ?? o?.customFields?.handoverSlot ?? ''),
        building: buildingName(o),
        at: Date.now(),
    };
    pendingHandovers.value = [item, ...pendingHandovers.value.filter(p => p.orderId !== item.orderId)];
    savePendingHandovers();
    return item;
}

function dismissHandover(h: PendingHandover) {
    pendingHandovers.value = pendingHandovers.value.filter(p => p.orderId !== h.orderId);
    savePendingHandovers();
}

function copyHandover(h: PendingHandover) {
    uni.setClipboardData({
        data: h.code,
        success: () => uni.showToast({ title: locale.t('riderDelivering.handoverCopied'), icon: 'none' }),
    });
}

function handoverExpired(h: PendingHandover) {
    return Date.now() - h.codeAt > HANDOVER_TTL_MS;
}

/** 有效至 HH:mm；已超时给出兜底提示（派单时后端会续期，不武断说“已失效”） */
function handoverValidText(h: PendingHandover) {
    if (handoverExpired(h)) return locale.t('riderDelivering.handoverExpiredTip');
    const d = new Date(h.codeAt + HANDOVER_TTL_MS);
    const p = (n: number) => String(n).padStart(2, '0');
    return locale.t('riderDelivering.handoverValidUntil').replace('{t}', `${p(d.getHours())}:${p(d.getMinutes())}`);
}

/** 批量交接：逐单列出新码，避免一次生成多个码时骑手漏看 */
function showHandoverBatch(items: PendingHandover[]) {
    const lines = items.map(h => `#${h.orderCode}  ${h.code}`).join('\n');
    uni.showModal({
        title: locale.t('riderDelivering.handoverBatchTitle'),
        content: `${lines}\n${locale.t('riderDelivering.pendingHandoverTip')}`,
        showCancel: false,
    });
}

loadPendingHandovers();

// 货到付款实收金额（送达前必填）：与取餐码同样的 Promise 化输入框
const cashDialog = ref<{ order: any; expected: number; value: string; resolve: (v: number | null) => void } | null>(null);

/** 返回实收金额（分）；null = 用户取消 */
function promptCash(o: any, expectedFen: number): Promise<number | null> {
    return new Promise<number | null>(resolve => {
        cashDialog.value = { order: o, expected: expectedFen, value: fmt(expectedFen), resolve };
    });
}

function cancelCash() {
    cashDialog.value?.resolve(null);
    cashDialog.value = null;
}

function confirmCash() {
    const d = cashDialog.value;
    if (!d) return;
    const yuan = Number(String(d.value ?? '').trim());
    const fen = Math.round(yuan * 100);
    if (!Number.isFinite(yuan) || !(fen > 0)) {
        uni.showToast({ title: locale.t('riderDelivering.cashRequired'), icon: 'none' });
        return;
    }
    d.resolve(fen);
    cashDialog.value = null;
}

/** 送达前解析 COD 应收：undefined=无需收款，null=用户取消，数字=实收分（后端 deliver 仍会二次校验） */
async function resolveCash(o: any): Promise<number | null | undefined> {
    let info: { required: boolean; amount: number } | null = null;
    try {
        info = await fetchCodInfo(o.id, o.channelToken);
    } catch {
        return undefined;
    }
    if (!info?.required) return undefined;
    return promptCash(o, Number(info.amount ?? 0));
}

onShow(async () => {
    if (!auth.token) {
        return uni.redirectTo({ url: '/pages/login/index?redirect=' + encodeURIComponent('/pkg-rider/pages/rider-delivering') });
    }
    stopTimers();
    loadPendingHandovers();
    buildingMap.value = await fetchBuildingMap().catch(() => ({}));
    await refresh();
    timer = setInterval(refresh, 8000);   // spec §6.2 任务页 8s 轮询
    // plan 2.2 位置上报：配送中每 5s 上报经纬度（gcj02），多任务逐单上报同一位置，失败静默
    locationReporter.start();
    // 进页面就后台预热定位（微信 JS-SDK 初始化 4~8s），点导航时命中缓存、不再空起点
    primeLocation();
});
// 与 rider-home 同款：onUnload（redirectTo/navigateBack 离开）与 onHide 都要清定时器，
// onShow 先 stopTimers 防叠加，否则 8s 轮询与 5s 定位上报会在页面销毁后持续泄漏。
function stopTimers() {
    clearInterval(timer);
    timer = null;
    locationReporter.stop();
}
onHide(stopTimers);
onUnload(stopTimers);

/**
 * plan 2.2 位置上报：交给导航模块的 reporter（唯一调用 uni.getLocation 的地方），
 * 上报位置同时写入导航起点缓存，避免导航与上报各取一次点、精度不一致。
 */
const locationReporter = createLocationReporter({
    activeTargets: () => activeOrders.value.filter(o => ['assigned', 'in_progress'].includes(status(o))),
    report: (orderId, lat, lng) => riderReportLocation(String(orderId), lat, lng),
});

/**
 * 导航起点（五级兜底）：缓存 → 微信 JS-SDK → 浏览器纠偏 → uni/wx.getLocation →
 * 后端最后上报位置 → 取货点/交接点。全部失败返回 null，导航照常打开、由地图 App 自行定位。
 *
 * 2026-12-22 修：微信里 JS-SDK 初始化要 4~8s，导航入口不能只等 2s；锚点级（取货点/交接点）
 * 必须无条件兜底（否则 GPS 一失败起点就空）；命中锚点时明确提示骑手核对。
 */
async function navOrigin(nav?: any, lazyAnchor?: () => Promise<NavPoint | null>): Promise<NavPoint | null> {
    const reported = activeOrders.value
        .filter(o => ['assigned', 'in_progress'].includes(status(o)))
        .map(o => o.customFields)
        .find(cf => isValidLatLng(cf?.riderLat, cf?.riderLng));
    // 兜底锚点按路线段位取：接力第二段交接点优先，第一段/直达店铺优先（详见 resolveNavAnchor）
    const anchor = resolveNavAnchor(nav, navLabels());
    const h5 = isH5Runtime();
    const { point, attempts } = await locateRider({
        // H5 复用结算页定位方案（微信 JS-SDK + 浏览器/腾讯 IP 兜底），需要比原生端更长的等待预算
        timeoutMs: h5 ? 12000 : 4000,
        budgetMs: h5 ? 13000 : 8000,
        providers: {
            backend: reported
                ? () => ({ lat: Number(reported.riderLat), lng: Number(reported.riderLng) })
                : undefined,
            fallback: anchor ? () => ({ lat: anchor.lat, lng: anchor.lng }) : undefined,
        },
    });
    if (!point) {
        // 多单路线等没有同步 nav 的场景：设备定位全部失败后再按需取异步锚点（不提前发请求）
        const lazy = lazyAnchor ? await lazyAnchor().catch(() => null) : null;
        if (lazy) {
            uni.showToast({ title: locale.t('riderDelivering.navOriginApprox'), icon: 'none' });
            return { lat: lazy.lat, lng: lazy.lng, name: locale.t('riderDelivering.navOrigin') };
        }
        if (attempts.some(a => a.reason === 'denied')) {
            promptLocationSetting({
                title: locale.t('riderDelivering.navLocateDeniedTitle'),
                content: locale.t('riderDelivering.navLocateDeniedContent'),
                confirm: locale.t('riderDelivering.navLocateDeniedConfirm'),
                cancel: locale.t('riderDelivering.contactKnown'),
            });
        }
        return null;
    }
    if (point.approximate) {
        uni.showToast({ title: locale.t('riderDelivering.navOriginApprox'), icon: 'none' });
    }
    return { lat: point.lat, lng: point.lng, name: locale.t('riderDelivering.navOrigin') };
}

/**
 * 二段送达点缺坐标兜底：楼栋未配经纬度、顾客下单也没标点时，全程导航拿不到客户坐标，
 * 只能用收货地址文本反查一次（腾讯 geocoder）；查不到就保持原样，由调用方降级为复制地址。
 */
async function withGeocodedTarget(nav: any) {
    if (!nav) return nav;
    const lat = Number(nav.buildingLat);
    const lng = Number(nav.buildingLng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) return nav;
    const text = String(nav.buildingDetail || nav.buildingName || '').trim();
    if (!text) return nav;
    const point = await forwardGeocode(text).catch(() => null);
    if (!point) return nav;
    return { ...nav, buildingLat: point.lat, buildingLng: point.lng };
}

function fmt(fen: number) { return (fen / 100).toFixed(2); }

async function refresh() {
    if (!tasks.value.length) loading.value = true;
    try {
        const list = await fetchMyTasks();
        tasks.value = list;
        loadError.value = '';
        // 勾选集清理：已不在活动列表的单移除勾选，避免幽灵计数
        const alive = new Set(list.map(o => String(o.id)));
        for (const id of [...checked.value]) {
            if (!alive.has(id)) checked.value.delete(id);
        }
    } catch (e: any) {
        // 失败保留旧列表（不清空），并明确提示，而不是显示“暂无任务”
        loadError.value = locale.t(
            classifyLoadError(e) === 'forbidden' ? 'riderDelivering.loadForbidden' : 'riderDelivering.loadFail',
        );
    } finally {
        loading.value = false;
    }
    // 路线面板打开或存在静默规划结果时：任务状态有变化（取货/送达/转单）才重算，避免轮询重复规划
    if ((routeOpen.value || routePlan.value) && routeSignature() !== routeSig) void loadRoute();
}

function buildingName(o: any) {
    return buildingMap.value[String(o.customFields?.buildingId)] ?? '';
}

function statusLabel(o: any) {
    switch (status(o)) {
        case 'assigned': return locale.t('riderDelivering.stAssigned');
        case 'in_progress': return locale.t('riderDelivering.stInProgress');
        case 'delivered': return locale.t('riderDelivering.stDelivered').replace('{n}', fmt(o.customFields?.riderEarning ?? 0));
        case 'exception': return locale.t('riderDelivering.stException');
        default: return '';
    }
}

const allAssigned = (g: any) => g.orders.every((o: any) => status(o) === 'assigned');
const anyInProgress = (g: any) => g.orders.some((o: any) => status(o) === 'in_progress');
const deliveredCount = (g: any) => g.orders.filter((o: any) => status(o) === 'delivered').length;
const groupUrged = (g: any) => g.orders.some((o: any) => o.customFields?.urged && status(o) !== 'delivered');

function checkedCount(g: any) {
    return g.orders.filter((o: any) => checked.value.has(String(o.id))).length;
}

function toggleCheck(o: any) {
    const id = String(o.id);
    if (checked.value.has(id)) checked.value.delete(id);
    else checked.value.add(id);
    // 触发 Set 响应式更新
    checked.value = new Set(checked.value);
}

function toggleRow(o: any) {
    expanded.value = expanded.value === String(o.id) ? null : String(o.id);
}

async function takePhoto(): Promise<string> {
    const res: any = await uni.chooseImage({ count: 1 });
    const path = res?.tempFilePaths?.[0];
    if (!path) throw new Error('cancel');
    const asset = await uploadCustomerAsset(path);
    return asset.source;
}

/** 批量开始取货：组内全部 assigned 单逐一推进（同组同渠道，token 逐单透传）；
 * 接力单（第一段已交接）逐单弹取餐码输入，取消则中止整组 */
async function startGroup(g: any) {
    busy.value = true;
    try {
        for (const o of g.orders.filter((x: any) => status(x) === 'assigned')) {
            let code: string | undefined;
            if (needsCode(o)) {
                const v = await promptCode(o);
                if (v == null) return;   // 取消取餐码输入：整组中止（后续单保持待取货）
                code = v;
            }
            let photos: string[] | undefined;
            if (needsPickupPhoto(o)) {
                try {
                    photos = [await takePhoto()];
                } catch {
                    uni.showToast({ title: locale.t('riderDelivering.pickupPhotoRequired'), icon: 'none' });
                    return;
                }
            }
            await startTask(o.id, code, o.channelToken, photos);
        }
        uni.showToast({ title: locale.t('riderDelivering.started'), icon: 'none' });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.opFail'), icon: 'none' });
    } finally {
        busy.value = false;
        await refresh();
    }
}

async function begin(o: any) {
    let code: string | undefined;
    if (needsCode(o)) {
        const v = await promptCode(o);
        if (v == null) return;
        code = v;
    }
    let photos: string[] | undefined;
    if (needsPickupPhoto(o)) {
        try {
            photos = [await takePhoto()];
        } catch {
            uni.showToast({ title: locale.t('riderDelivering.pickupPhotoRequired'), icon: 'none' });
            return;
        }
    }
    busy.value = true;
    try {
        await startTask(o.id, code, o.channelToken, photos);
        uni.showToast({ title: locale.t('riderDelivering.started'), icon: 'none' });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.opFail'), icon: 'none' });
    } finally {
        busy.value = false;
        await refresh();
    }
}

/* ===== 同交接点批量取货（P1-3）：按渠道+交接点分组，一次提交多单 ===== */
const batchDialog = ref<{
    point: string;
    channelToken: string;
    items: Array<{ order: any; code: string }>;
} | null>(null);
const batchBusy = ref(false);

/** 待取货且同渠道同交接点 ≥2 单才展示批量入口（交接码仍逐单校验） */
const pickupGroups = computed(() => groupPickupOrders(tasks.value));

function openBatchPick(g: { point: string; channelToken: string; channelName: string; orders: any[] }) {
    batchDialog.value = {
        point: `${g.channelName ? g.channelName + ' · ' : ''}${g.point}`,
        channelToken: g.channelToken,
        items: g.orders.map(o => ({ order: o, code: '' })),
    };
}

function cancelBatchPick() {
    batchDialog.value = null;
}

async function confirmBatchPick() {
    const d = batchDialog.value;
    if (!d || batchBusy.value) return;
    for (const it of d.items) {
        if (!needsCode(it.order)) continue;
        if (String(it.code ?? '').trim().length !== 4) {
            uni.showToast({ title: locale.t('riderDelivering.codeRequired'), icon: 'none' });
            return;
        }
    }
    batchBusy.value = true;
    try {
        const res = await batchStartTasks(
            d.items.map(it => ({ orderId: String(it.order.id), code: String(it.code ?? '').trim() || undefined })),
            d.channelToken,
        );
        const okCount = res.filter(r => r.ok).length;
        const failed = res.find(r => !r.ok);
        const doneText = locale.t('riderDelivering.batchDone').replace('{n}', String(okCount));
        uni.showToast({
            title: (failed ? `${doneText} · ${failed.message || locale.t('riderDelivering.opFail')}` : doneText).slice(0, 40),
            icon: 'none',
        });
        if (!failed) batchDialog.value = null;
        else {
            // 失败单保留在弹窗里（已成功的单移除以避免重复提交）
            const okIds = new Set(res.filter(r => r.ok).map(r => String(r.orderId)));
            d.items = d.items.filter(it => !okIds.has(String(it.order.id)));
            if (!d.items.length) batchDialog.value = null;
        }
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.opFail'), icon: 'none' });
    } finally {
        batchBusy.value = false;
        await refresh();
    }
}

/** A3：骑手主动刷新交接码（仅已派单未取餐的接力单）。新码 10 分钟内有效，旧码立即失效；
 *  后端同单 3 分钟限频，超频会返回可读提示。刷新后直接弹窗展示新码，便于立刻核对取餐。 */
async function refreshHandoverCode(o: any) {
    if (!needsCode(o)) return;
    busy.value = true;
    try {
        const code = await resendHandoverCode(o.id, o.channelToken);
        uni.showModal({
            title: locale.t('riderDelivering.codeRefreshed'),
            content: `${locale.t('riderDelivering.codeRefreshedTip').replace('{code}', code)}\n${locale.t('riderDelivering.codeRefreshWarn')}`,
            showCancel: false,
        });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.codeRefreshFail'), icon: 'none' });
    } finally {
        busy.value = false;
        await refresh();
    }
}

/** 勾选批量送达：一次拍照存证，逐单调 campusDeliverTask（同一照片，各单独立入账分成）。
 *  自营 R1/R2 子单走「送达交接点」，不拍照、不直达学生。 */
async function deliverGroup(g: any) {
    const targets = g.orders.filter((o: any) => checked.value.has(String(o.id)) && status(o) === 'in_progress');
    if (!targets.length) return;
    try {
        // COD 实收先逐单确认（取消则整组中止），再统一拍照存证
        const cashMap = new Map<string, number>();
        for (const o of targets) {
            if (needsHandoverPoint(o)) continue;
            const cash = await resolveCash(o);
            if (cash === null) return;
            if (cash != null) cashMap.set(String(o.id), cash);
        }
        const needPhoto = targets.some((o: any) => !needsHandoverPoint(o));
        const photo = needPhoto ? await takePhoto() : '';   // 送达拍照必填（spec §6.2.2），批量共用一张
        busy.value = true;
        let ok = 0;
        const madeCodes: PendingHandover[] = [];
        for (const o of targets) {
            try {
                if (needsHandoverPoint(o)) {
                    const ret = await ownedArrivedTask(o.id, undefined, undefined, o.channelToken);
                    const h = addPendingHandover(o, ret);
                    if (h) madeCodes.push(h);
                } else await deliverTask(o.id, [photo], undefined, o.channelToken, cashMap.get(String(o.id)));
                checked.value.delete(String(o.id));
                ok++;
            } catch { /* 单单失败不阻断其余子单，refresh 后状态如实 */ }
        }
        checked.value = new Set(checked.value);
        if (madeCodes.length) showHandoverBatch(madeCodes);
        else uni.showToast({ title: locale.t('riderDelivering.deliveredN').replace('{n}', String(ok)), icon: 'success' });
    } catch (e: any) {
        if (e?.message !== 'cancel') {
            uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.deliverFail'), icon: 'none' });
        }
    } finally {
        busy.value = false;
        await refresh();
    }
}

async function deliverOne(o: any) {
    try {
        const cash = await resolveCash(o);   // COD 单先确认实收金额（取消则中止）
        if (cash === null) return;
        const photo = await takePhoto();
        busy.value = true;
        await deliverTask(o.id, [photo], undefined, o.channelToken, cash);
        uni.showToast({ title: locale.t('riderDelivering.deliveredOne'), icon: 'success' });
    } catch (e: any) {
        if (e?.message !== 'cancel') {
            uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.deliverFail'), icon: 'none' });
        }
    } finally {
        busy.value = false;
        await refresh();
    }
}

/** 自营 R1/R2：送达校园交接点（订单入厅等待拾光传信者接力，无需送达照片）；
 *  送达即生成 4 位交接码，留在交接点向第二段骑手出示、当面核对 */
async function ownedArrive(o: any) {
    busy.value = true;
    try {
        const ret = await ownedArrivedTask(o.id, undefined, undefined, o.channelToken);
        const h = addPendingHandover(o, ret);
        if (h) {
            uni.showModal({
                title: locale.t('riderDelivering.handoverReadyTitle'),
                content: locale.t('riderDelivering.handoverReadyTip')
                    .replace('{code}', h.code)
                    .replace('{p}', h.point || locale.t('riderDelivering.navHandover')),
                showCancel: false,
            });
        } else {
            uni.showToast({ title: locale.t('riderDelivering.deliverHandoverDone'), icon: 'none' });
        }
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.deliverHandoverFail'), icon: 'none' });
    } finally {
        busy.value = false;
        await refresh();
    }
}

async function transfer(o: any, picked: boolean) {
    try {
        let photos: string[] = [];
        if (picked) photos = [await takePhoto()]; // 已取货转单强制拍照交接（spec §6.2.4）
        busy.value = true;
        await transferTask(o.id, photos, undefined, o.channelToken);
        uni.showToast({ title: locale.t('riderDelivering.toHall'), icon: 'none' });
    } catch (e: any) {
        if (e?.message !== 'cancel') {
            uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.transferFail'), icon: 'none' });
        }
    } finally {
        busy.value = false;
        await refresh();
    }
}

/** 拒单（仅未取货）：订单回大厅 + 扣信用分，需二次确认 */
function reject(o: any) {
    uni.showModal({
        title: locale.t('riderDelivering.rejectTitle'),
        content: locale.t('riderDelivering.rejectConfirm'),
        success: async (res: any) => {
            if (!res.confirm) return;
            busy.value = true;
            try {
                await rejectAssignment(o.id, o.channelToken);
                uni.showToast({ title: locale.t('riderDelivering.rejected'), icon: 'none' });
            } catch (e: any) {
                uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.rejectFail'), icon: 'none' });
            } finally {
                busy.value = false;
                await refresh();
            }
        },
    });
}

/** 导航按钮文案：未取货=去取货点，配送中=去送达点 */
function navLabel(o: any) {
    return locale.t(status(o) === 'in_progress' ? 'riderDelivering.navDropoff' : 'riderDelivering.navPickup');
}

/** 导航标签（i18n 兜底文案，供全程导航/复制地址使用） */
function navLabels() {
    return {
        store: locale.t('riderDelivering.navStore'),
        handover: locale.t('riderDelivering.navHandover'),
        building: locale.t('riderDelivering.navBuilding'),
    };
}

/** 导航结果提示：失败提示联系顾客；桌面端只是复制地址，必须明确告知（否则点了像没反应） */
function notifyNavResult(ok: boolean) {
    if (!ok) {
        uni.showToast({ title: locale.t('riderDelivering.navNoAddr'), icon: 'none' });
        return;
    }
    if (detectNavEnv() === 'h5-desktop') {
        uni.showToast({ title: locale.t('riderDelivering.navCopied'), icon: 'none' });
    }
}

/** 配送导航：按段位只给当前阶段目的地（第一段：店铺→交接点；第二段：交接点→收货楼栋；直达：店铺→楼栋） */
async function openNav(o: any) {
    try {
        const nav = await withGeocodedTarget(await fetchRiderNav(o.id));
        const route = String(nav?.fulfillmentRoute ?? o?.customFields?.fulfillmentRoute ?? '');
        const relay = route === 'R1' || route === 'R2';
        // 段位以后端显式 leg 为准（旧后端无 leg 时退回 isSecondLeg）
        const secondLeg = nav?.leg != null ? Number(nav.leg) === 2 : !!nav?.isSecondLeg;
        const store = toPoint({
            lat: nav?.storeLat, lng: nav?.storeLng,
            name: nav?.storeName || locale.t('riderDelivering.navStore'), address: nav?.storeAddress,
        });
        const building = toPoint({
            lat: nav?.buildingLat, lng: nav?.buildingLng,
            name: nav?.buildingName || locale.t('riderDelivering.navBuilding'), address: nav?.buildingDetail,
        });
        const handover = toPoint({
            lat: nav?.handoverPointLat, lng: nav?.handoverPointLng,
            name: nav?.handoverPointName || locale.t('riderDelivering.navHandover'),
            address: nav?.handoverPointAddress,
        });
        // 接力单两段都依赖交接点：缺坐标时明确报错，避免把骑手导到错误地址
        if (relay && !handover) {
            uni.showToast({ title: locale.t('riderDelivering.navHandoverMissing'), icon: 'none' });
            return;
        }
        const pickup = secondLeg ? handover : store;
        const dropoff = relay && !secondLeg ? handover : building;
        const target = status(o) === 'in_progress' ? dropoff : pickup;
        if (!target) {
            // 送达点未标点（校外直送常见）：把收货地址复制给骑手，比只提示「无坐标」更有用
            const addr = String(nav?.buildingDetail || nav?.buildingName || '').trim();
            if (addr) {
                await executeNavPlan({ primary: { kind: 'copy', text: addr }, fallbacks: [] });
                uni.showModal({
                    title: locale.t('riderDelivering.navDropoff'),
                    content: locale.t('riderDelivering.navNoTarget').replace('{addr}', addr),
                    showCancel: false,
                    confirmText: locale.t('riderDelivering.contactKnown'),
                });
                return;
            }
            uni.showToast({ title: locale.t('riderDelivering.navNoAddr'), icon: 'none' });
            return;
        }
        // 跨端适配：小程序走内置地图，H5 走腾讯/高德 URI，桌面复制地址；首选失败自动降级。
        // 单点导航也必须带骑手起点：H5 不带起点时会依赖设备定位，微信里恰好是「定位失败」的重灾区。
        const origin = await navOrigin(nav);
        notifyNavResult(await executeNavPlan(planNav(detectNavEnv(), target, { key: getNavKey(), origin })));
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.navFail'), icon: 'none' });
    }
}

/** 组卡导航目标：优先未取货子单（先取后送），其次在途子单；无可用子单返回 null */
function groupNavOrder(g: any) {
    return pickGroupNavOrder(g?.orders);
}

/** 组卡导航文案：统一为「导航到当前站」，实际目标由多单路线决定 */
function groupNavLabel(g: any) {
    return groupNavOrder(g) ? locale.t('riderDelivering.routePlanNext') : '';
}

/** 组卡导航：按多单路线导航到当前站（首次点按静默规划该组，不打断任务列表）；
 *  规划失败（缺点/接口异常）退化为单子单导航，保证按钮始终可用。 */
async function navGroupRoute(g: any) {
    if (routeBusy.value) return;
    const gid = String(g?.gid ?? '');
    if (!isRouteUsable(routePlan.value, routeGid.value, gid)) {
        routeBusy.value = true;
        if (routeGid.value !== gid) routePlan.value = null;
        routeGid.value = gid;
        routeIdx.value = 0;
        try {
            await loadRoute();
        } finally {
            routeBusy.value = false;
        }
    }
    const target = pickGroupNavTarget(routePlan.value, routeGid.value, gid, routeIdx.value, g?.orders);
    if (target?.kind === 'stop') navRouteStop(target.stop);
    else if (target?.kind === 'order') await openNav(target.order);
}

/** 一键全程导航：跨端适配（H5 支持途经点；小程序/App 先导当前终点并保留逐段导航），失败提示 */
async function openFullNav(o: any) {
    try {
        const nav = await withGeocodedTarget(await fetchRiderNav(o.id));
        const origin = await navOrigin(nav);
        const plan = planFullNav(detectNavEnv(), nav, navLabels(), { key: getNavKey(), origin });
        if (!plan) {
            // 送达点未标点（校外直送/楼栋无坐标）：不能报「未配置地图 Key」，改为复制收货地址供地图 App 搜索
            const addr = String(nav?.buildingDetail || nav?.buildingName || '').trim();
            if (addr) {
                await executeNavPlan({ primary: { kind: 'copy', text: addr }, fallbacks: [] });
                uni.showModal({
                    title: locale.t('riderDelivering.fullNav'),
                    content: locale.t('riderDelivering.fullNavNoTarget').replace('{addr}', addr),
                    showCancel: false,
                    confirmText: locale.t('riderDelivering.contactKnown'),
                });
                return;
            }
            uni.showToast({ title: locale.t('riderDelivering.navNoAddr'), icon: 'none' });
            return;
        }
        const ok = await executeNavPlan(plan);
        if (!ok) {
            uni.showToast({ title: locale.t('riderDelivering.fullNavUnavailable'), icon: 'none' });
        } else if (detectNavEnv() === 'h5-desktop') {
            uni.showToast({ title: locale.t('riderDelivering.navCopied'), icon: 'none' });
        }
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.navFail'), icon: 'none' });
    }
}

/** 拉取多单路线（先取后送）；失败只提示不改动已展示内容 */
async function loadRoute() {
    try {
        routePlan.value = await fetchRiderRoutePlan(routeGid.value ? { groupId: routeGid.value } : {});
        if (routeIdx.value >= (routePlan.value?.stops?.length ?? 0)) routeIdx.value = 0;
        routeSig = routeSignature();
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.routePlanFail'), icon: 'none' });
    }
}

/** 打开组卡的多单路线面板：默认规划该路线组，面板内按站顺序导航 */
async function openRoute(g: any) {
    if (routeBusy.value) return;
    routeBusy.value = true;
    const gid = String(g?.gid ?? '');
    // 切换路线组时清掉上一组结果，避免规划失败时展示错组的站点
    if (routeGid.value !== gid) routePlan.value = null;
    routeGid.value = gid;
    routeIdx.value = 0;
    routeOpen.value = true;
    try {
        await loadRoute();
        if (!routePlan.value?.stops?.length) {
            uni.showToast({ title: locale.t('riderDelivering.routePlanEmpty'), icon: 'none' });
        }
    } finally {
        routeBusy.value = false;
    }
}

function closeRoute() {
    closeTrack();
    routeOpen.value = false;
    routePlan.value = null;
    routeIdx.value = 0;
    routeSig = '';
}

/** 打开全程路线：拉多站折线（腾讯骑行失败时后端已回退停靠点直线） */
async function openTrack() {
    if (trackBusy.value) return;
    trackBusy.value = true;
    try {
        const track = await fetchRiderRouteTrack(routeGid.value ? { groupId: routeGid.value } : {});
        trackPoints.value = (Array.isArray(track?.points) ? track.points : [])
            .map((p: any) => ({ lat: Number(p?.lat), lng: Number(p?.lng) }))
            .filter((p: any) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        trackSource.value = String(track?.source ?? 'straight');
        if (!trackPoints.value.length) {
            uni.showToast({ title: locale.t('riderDelivering.routeTrackEmpty'), icon: 'none' });
            return;
        }
        trackOpen.value = true;
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.routeTrackFail'), icon: 'none' });
    } finally {
        trackBusy.value = false;
    }
}

function closeTrack() {
    trackOpen.value = false;
    trackPoints.value = [];
    trackSource.value = 'straight';
}

/** 当前应导航的站：操作后站点减少时自动回退到最后一站，避免索引越界 */
function currentRouteStop() {
    return pickCurrentRouteStop(routePlan.value?.stops, routeIdx.value);
}

/** 导航到指定停靠点（gcj02，与 campusRiderNav 同源坐标）：跨端适配 + 失败降级复制 */
async function navRouteStop(stop: any) {
    if (!stop) return;
    const i = Number(stop.seq) - 1;
    if (i >= 0) routeIdx.value = i;
    const point = toPoint({ lat: stop.lat, lng: stop.lng, name: String(stop.name ?? ''), address: String(stop.address ?? '') });
    // 设备定位失败时的近似起点：优先上一站；第一站取该站订单的取货/交接锚点（仅失败后按需请求）
    const origin = await navOrigin(undefined, async () => {
        const prev = i > 0 ? routePlan.value?.stops?.[i - 1] : null;
        if (prev) {
            return toPoint({ lat: prev.lat, lng: prev.lng, name: String(prev.name ?? ''), address: String(prev.address ?? '') });
        }
        const oid = stop?.ops?.[0]?.orderId;
        const order = tasks.value.find((t: any) => String(t.id) === String(oid));
        if (!order) return null;
        try {
            const nav = await fetchRiderNav(order.id);
            return resolveNavAnchor(nav, navLabels());
        } catch {
            return null;
        }
    });
    notifyNavResult(await executeNavPlan(planNav(detectNavEnv(), point, { key: getNavKey(), origin })));
}

/** 本单拨打次数（本地记录）：连续拨打未接通时引导上报「联系不上顾客」 */
function bumpCallCount(o: any): number {
    try {
        const key = `rider_call_count_${o.id}`;
        const n = Number(uni.getStorageSync(key) || 0) + 1;
        uni.setStorageSync(key, n);
        return n;
    } catch {
        return 1;
    }
}

/** P2-6 联系顾客（号码保护）：走 campusRiderCustomerContact，展示 display/callable，
 *  开启号码保护时拿到的是脱敏号或虚拟号；callable 为空表示不可拨（脱敏降级）。
 *  跨端：小程序/App 拨打，H5 手机端可拨可短信，桌面只能复制；连续 3 次拨打未接通引导上报异常。 */
async function contactCustomer(o: any) {
    try {
        const c = await riderCustomerContact(o.id, o.channelToken);
        if (!c?.display) {
            uni.showToast({ title: locale.t('riderDelivering.contactNoPhone'), icon: 'none' });
            return;
        }
        const tip = c.protected ? locale.t('riderDelivering.contactProtectedTip') : '';
        // 不可拨（脱敏降级）：明确告知无法直拨，避免骑手反复点「拨打」或私下索号
        const maskedTip = c.callable ? '' : locale.t('riderDelivering.contactMaskedTip');
        const plan = planCall(detectNavEnv(), c.callable ?? '');
        const actions = plan?.actions ?? [];
        const canDial = actions.some(a => a.kind === 'call' || a.kind === 'sms');
        const modalContent = [c.display, maskedTip, tip, c.note || ''].filter(Boolean).join('\n');
        // 无拨号能力（脱敏号 / 桌面浏览器）：弹窗展示号码并提供复制
        if (!canDial) {
            uni.showModal({
                title: locale.t('riderDelivering.contactTitle'),
                content: modalContent,
                showCancel: !!plan?.phone,
                cancelText: locale.t('riderDelivering.contactKnown'),
                confirmText: plan?.phone ? locale.t('riderDelivering.contactCopy') : locale.t('riderDelivering.contactKnown'),
                success: async (res: any) => {
                    if (res.confirm && plan?.phone) {
                        const ok = await executeCallAction({ kind: 'copy', text: plan.phone }, plan.phone);
                        uni.showToast({
                            title: ok ? locale.t('riderDelivering.contactCopied') : locale.t('riderDelivering.contactFail'),
                            icon: 'none',
                        });
                    }
                },
            });
            return;
        }
        const labelOf = (a: { kind: string }) => (a.kind === 'call'
            ? locale.t('riderDelivering.contactCall')
            : a.kind === 'sms'
                ? locale.t('riderDelivering.contactSms')
                : locale.t('riderDelivering.contactCopy'));
        uni.showActionSheet({
            itemList: actions.map(labelOf),
            success: async (res: any) => {
                const action = actions[res.tapIndex];
                if (!action) return;
                const ok = await executeCallAction(action, plan!.phone);
                if (!ok) {
                    uni.showToast({ title: locale.t('riderDelivering.contactFail'), icon: 'none' });
                    return;
                }
                if (action.kind === 'copy') {
                    uni.showToast({ title: locale.t('riderDelivering.contactCopied'), icon: 'none' });
                    return;
                }
                // 拨出后无法感知是否接通：连续 3 次拨打即引导上报「联系不上顾客」
                if (action.kind === 'call' && bumpCallCount(o) >= 3) {
                    uni.showModal({
                        title: locale.t('riderDelivering.contactTitle'),
                        content: locale.t('riderDelivering.contactNoAnswer'),
                        confirmText: locale.t('riderDelivering.contactReport'),
                        cancelText: locale.t('riderDelivering.contactKnown'),
                        success: (r: any) => {
                            if (!r.confirm) return;
                            openExcPanel(o);
                            if (excTypes.value.some(t => t.key === 'no_recipient')) excType.value = 'no_recipient';
                        },
                    });
                }
            },
        });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.contactFail'), icon: 'none' });
    }
}

function openExcPanel(o: any) {
    excTarget.value = o;
    excPanelOpen.value = true;
    expanded.value = null;
    if (excType.value && !excTypes.value.some(t => t.key === excType.value)) excType.value = '';
}

function previewExcPhoto(i: number) {
    uni.previewImage({ urls: excPhotos.value, current: excPhotos.value[i] });
}

async function addExcPhoto() {
    try {
        const photo = await takePhoto();
        if (excPhotos.value.length < 3) excPhotos.value.push(photo);
    } catch (e: any) {
        if (e?.message !== 'cancel') {
            uni.showToast({ title: locale.t('riderDelivering.photoFail'), icon: 'none' });
        }
    }
}

async function submitException() {
    if (!excTarget.value) return;
    if (!excType.value) {
        uni.showToast({ title: locale.t('riderDelivering.excPickType'), icon: 'none' });
        return;
    }
    if (excType.value === 'other' && !excNote.value.trim()) {
        uni.showToast({ title: locale.t('riderDelivering.excNoteRequired'), icon: 'none' });
        return;
    }
    if (excType.value === 'food_spilled' && !excPhotos.value.length) {
        uni.showToast({ title: locale.t('riderDelivering.excPhotoRequired'), icon: 'none' });
        return;
    }
    excSubmitting.value = true;
    try {
        await reportException(
            excTarget.value.id, excType.value, excPhotos.value,
            excNote.value.trim() || undefined, excTarget.value.channelToken,
        );
        uni.showToast({ title: locale.t('riderDelivering.excSubmitted'), icon: 'none' });
        excPanelOpen.value = false;
        excType.value = '';
        excNote.value = '';
        excPhotos.value = [];
        await refresh();
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.excSubmitFail'), icon: 'none' });
    } finally {
        excSubmitting.value = false;
    }
}
</script>

<style scoped lang="scss">
.delivering { padding: 24rpx; display: flex; flex-direction: column; gap: 20rpx; }
.load-err { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding: 20rpx 24rpx; border-radius: $radius-card; background: #fdf3e0; }
.le-txt { flex: 1; font-size: 24rpx; color: #b45309; }
.le-retry { font-size: 24rpx; color: $brand-color; font-weight: 600; padding: 4rpx 8rpx; }
.task-card { background: $surface; border-radius: $radius-card; padding: 32rpx; }

/* 路线任务组卡（plan 3.3 方案 A） */
.task-card.group { border: 2rpx solid $brand-color; }
.ghead { display: flex; justify-content: space-between; align-items: center; gap: 12rpx; }
.gname { font-size: 30rpx; font-weight: 600; color: $text; }
.gbadge { flex: none; font-size: 22rpx; color: #0a8f4d; background: rgba(29, 201, 129, .12); padding: 4rpx 16rpx; border-radius: 999rpx; }
.gmeta { display: block; font-size: 24rpx; color: $text-muted; margin: 8rpx 0 16rpx; }
.gmeta.warn { color: #e02020; }

/* 子单行 */
.subwrap { margin-bottom: 12rpx; }
.sub { display: flex; align-items: center; gap: 16rpx; background: rgba(0, 0, 0, .03); border-radius: $radius-card; padding: 20rpx; }
.ck { flex: none; width: 44rpx; height: 44rpx; border-radius: 999rpx; border: 2rpx solid $text-muted; background: $surface;
      display: flex; align-items: center; justify-content: center; font-size: 26rpx; color: transparent; }
.ck.on { background: $brand-color; border-color: $brand-color; color: #fff; font-weight: 700; }
.sub-info { flex: 1; min-width: 0; }
.sub-top { display: flex; justify-content: space-between; align-items: center; gap: 12rpx; }
.code { font-size: 26rpx; color: $text-muted; }
.owned-tag { margin-left: 8rpx; font-size: 20rpx; color: #7c3aed; background: rgba(124, 58, 237, .12); padding: 2rpx 12rpx; border-radius: 999rpx; }
.amt { font-size: 26rpx; font-weight: 600; color: #0a8f4d; }
.sub-st { display: block; font-size: 24rpx; color: $text-muted; margin-top: 4rpx; }
.sub-items { display: block; font-size: 22rpx; color: $text-muted; margin-top: 2rpx;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 单子单操作行 */
.rowops { display: flex; flex-wrap: wrap; gap: 12rpx; padding: 12rpx 0 0 20rpx; }

.code, .addr, .slot, .sla, .urged, .handover, .items { display: block; }
.addr { font-size: 30rpx; font-weight: 600; color: $text; margin-top: 8rpx; }
/* 商品摘要：取货/送达前核对名称与件数 */
.items { font-size: 24rpx; color: $text-muted; margin-top: 4rpx;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 取货店铺：第一段到店取货与联系商家 */
.store { margin-top: 10rpx; padding: 12rpx 16rpx; background: rgba(29, 201, 129, .06); border-radius: 12rpx; }
.store-name { display: block; font-size: 24rpx; font-weight: 600; color: $text; }
.store-addr { display: block; font-size: 22rpx; color: $text-muted; margin-top: 4rpx; }
.store-phone { display: block; font-size: 22rpx; color: $brand-color; margin-top: 4rpx; }
.handover { font-size: 24rpx; color: $brand-color; margin-top: 6rpx; }
.handover-addr { display: block; font-size: 22rpx; color: $text-muted; margin-top: 2rpx; }
.slot { font-size: 24rpx; color: $text-muted; margin-top: 8rpx; }
.sla { font-size: 24rpx; color: $text-muted; margin-top: 4rpx; }
.urged { font-size: 24rpx; color: #e02020; margin-top: 8rpx; }
.actions { margin-top: 24rpx; display: flex; flex-direction: column; gap: 16rpx; }
.picked, .done, .exc { font-size: 26rpx; color: $text; text-align: center; padding: 8rpx 0; }
.act { background: $brand-color; color: #fff; border-radius: 999rpx; font-size: 30rpx; }
.act.ghost { background: transparent; border: 2rpx solid $text-muted; color: $text-muted; }
.act.small { font-size: 24rpx; padding: 0 24rpx; line-height: 56rpx; min-height: 56rpx; }
.gnavbtn { align-self: flex-start; margin: 8rpx 0 4rpx; width: auto; }

/* 多单路线（先取后送）停靠点列表 */
.route-stop { display: flex; align-items: center; gap: 20rpx; padding: 20rpx; border-radius: $radius-card; background: rgba(0, 0, 0, .03); margin-bottom: 12rpx; }
.route-stop.current { border: 2rpx solid $brand-color; background: rgba(29, 201, 129, .06); }
.route-seq { flex: none; width: 48rpx; height: 48rpx; line-height: 48rpx; text-align: center; border-radius: 999rpx; background: $brand-color; color: #fff; font-size: 24rpx; font-weight: 600; }
.route-info { flex: 1; min-width: 0; }
.route-name { display: block; font-size: 28rpx; font-weight: 600; color: $text; }
.route-ops { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 6rpx; }
.route-op { font-size: 22rpx; padding: 2rpx 12rpx; border-radius: 999rpx; color: #0a8f4d; background: rgba(29, 201, 129, .12); }
.route-op.dropoff { color: #2563eb; background: rgba(37, 99, 235, .12); }
.route-eta { display: block; font-size: 22rpx; color: $text-muted; margin-top: 6rpx; }
.route-late { display: block; font-size: 22rpx; color: #dc2626; margin-top: 4rpx; }
.route-go { flex: none; font-size: 30rpx; }
.act[disabled] { opacity: .5; }
.extra { margin-top: 16rpx; display: flex; flex-wrap: wrap; gap: 12rpx; }
.extra .act { flex: 1 1 45%; }

/* 异常上报面板 */
.exc-chips { display: flex; flex-wrap: wrap; gap: 12rpx; margin-bottom: 16rpx; }
.chip { font-size: 24rpx; color: $text-muted; border: 2rpx solid $text-muted; border-radius: 999rpx; padding: 8rpx 24rpx; }
.chip.on { color: #0a8f4d; border-color: $brand-color; background: rgba(29, 201, 129, .08); }
.exc-note { width: 100%; box-sizing: border-box; min-height: 120rpx; background: rgba(0, 0, 0, .03); border-radius: $radius-card; padding: 20rpx; font-size: 26rpx; margin-bottom: 16rpx; }
.exc-photos { display: flex; gap: 12rpx; margin-bottom: 16rpx; }
.shot { position: relative; width: 140rpx; height: 140rpx; border-radius: $radius-card; overflow: hidden; }
.shot image { width: 100%; height: 100%; }
.shot .del { position: absolute; top: 0; right: 0; width: 40rpx; height: 40rpx; line-height: 40rpx; text-align: center; background: rgba(0, 0, 0, .5); color: #fff; font-size: 24rpx; }
.shot.add { border: 2rpx dashed $text-muted; display: flex; align-items: center; justify-content: center; font-size: 24rpx; color: $text-muted; }

/* 取餐码输入 */
.code-input { width: 100%; box-sizing: border-box; background: rgba(0, 0, 0, .03); border-radius: $radius-card; padding: 20rpx; font-size: 40rpx; letter-spacing: 12rpx; text-align: center; margin: 16rpx 0; }
/* 实收金额：普通数字，不需要取餐码的宽字距；显式高度避免 uni-input 内层输入框被裁切 */
.cash-input { font-size: 36rpx; letter-spacing: 0; height: 96rpx; line-height: 96rpx; padding: 0 24rpx; }
.code-ops { display: flex; gap: 16rpx; }
.code-ops .act { flex: 1; }
/* 批量取货：交接点分组 + 逐单交接码输入 */
.batch-group { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin: 12rpx 0; }
.batch-group .act { width: auto; margin: 0; }
.batch-row { display: flex; align-items: center; gap: 16rpx; margin: 12rpx 0; }
.batch-code { flex: 1; font-size: 26rpx; color: #333; }
.batch-row .code-input { flex: 1; width: auto; margin: 0; font-size: 32rpx; letter-spacing: 8rpx; }
.batch-nocode { color: #999; font-size: 24rpx; }

/* 全程路线地图覆盖层 */
.track-mask { position: fixed; top: 0; left: 0; right: 0; bottom: 0; z-index: 999; background: #000; display: flex; flex-direction: column; }
.track-map { flex: 1; width: 100%; }
.track-empty { flex: 1; display: flex; align-items: center; justify-content: center; padding: 40rpx; text-align: center; font-size: 26rpx; color: #fff; }
.track-bar { display: flex; align-items: center; gap: 16rpx; padding: 20rpx 24rpx; background: $surface; }
.track-src { flex: 1; font-size: 24rpx; color: $text-muted; }

/* 全部送达完成态 */
.done-card { display: flex; flex-direction: column; gap: 8rpx; }
.done-hd { font-size: 32rpx; font-weight: 600; color: #0a8f4d; }
.done-row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding: 16rpx 0; border-bottom: 1rpx solid rgba(0, 0, 0, .06); }
.done-zone { font-size: 24rpx; color: $text-muted; }
.done-amt { font-size: 28rpx; font-weight: 600; color: #0a8f4d; }

/* 第一段待交接：向第二段骑手出示的大号交接码 */
.handover-card { border: 2rpx solid $brand-color; background: rgba(29, 201, 129, .06); }
.ho-item { padding: 20rpx 0; border-top: 1rpx solid rgba(0, 0, 0, .06); }
.ho-item:first-of-type { border-top: 0; }
.ho-top { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.ho-order { font-size: 24rpx; color: $text-muted; }
.ho-point { font-size: 26rpx; font-weight: 600; color: $text; }
.ho-slot, .ho-to { display: block; font-size: 24rpx; color: $text-muted; margin-top: 4rpx; }
.ho-code { display: block; font-size: 88rpx; line-height: 1.15; font-weight: 700; letter-spacing: 16rpx; text-align: center; color: #0a8f4d; margin: 12rpx 0 4rpx; }
.ho-valid { display: block; font-size: 22rpx; color: $text-muted; text-align: center; margin-bottom: 12rpx; }
.ho-valid.expired { color: #dc2626; }
</style>

<template>
    <view class="delivering">
        <!-- 加载失败要和“成功但为空”区分：失败时保留旧列表并明确提示 -->
        <view class="load-err" v-if="loadError">
            <text class="le-txt">{{ loadError }}</text>
            <text class="le-retry" @tap="refresh">{{ $t('riderDelivering.retry') }}</text>
        </view>
        <EmptyState v-if="!loadError && !loading && !activeOrders.length && !recentDone.length" :text="$t('riderDelivering.empty')" />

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
            <text class="gmeta warn" v-if="groupUrged(g)">{{ $t('riderDelivering.urgedGroup') }}</text>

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
                    </view>
                </view>
                <!-- 单子单操作行 -->
                <view class="rowops" v-if="expanded === String(o.id)">
                    <button class="act ghost small" @tap="openNav(o)">{{ $t('riderDelivering.nav') }}</button>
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
            <text class="addr">📍 {{ o.customFields?.campusZone || '' }} {{ buildingName(o) }}</text>
            <text class="slot" v-if="o.customFields?.deliverySlotText">{{ $t('riderDelivering.expectSlot').replace('{t}', o.customFields.deliverySlotText) }}</text>
            <text class="sla">{{ $t('riderDelivering.sla') }}</text>
            <text class="urged" v-if="o.customFields?.urged">{{ $t('riderDelivering.urged') }}</text>

            <view class="actions">
                <block v-if="o.customFields?.deliveryStatus === 'assigned'">
                    <button class="act" :disabled="busy" @tap="begin(o)">{{ $t('riderDelivering.startSingle') }}</button>
                    <button v-if="needsCode(o)" class="act ghost" :disabled="busy" @tap="refreshHandoverCode(o)">{{ $t('riderDelivering.codeRefresh') }}</button>
                    <button class="act ghost" :disabled="busy" @tap="transfer(o, false)">{{ $t('riderDelivering.transferNoPick') }}</button>
            <text class="handover" v-if="relayOrder(o) && o.customFields?.handoverPointName">
                {{ $t('riderDelivering.handoverPoint') }}：{{ o.customFields?.handoverPointName }}
                <text v-if="o.customFields?.handoverSlot"> · {{ $t('riderDelivering.handoverSlotLabel').replace('{s}', o.customFields.handoverSlot) }}</text>
            </text>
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
                <button class="act ghost small" @tap="openNav(o)">{{ $t('riderDelivering.nav') }}</button>
                <button class="act ghost small" @tap="contactCustomer(o)">{{ $t('riderDelivering.contactCustomer') }}</button>
                <button class="act ghost small" @tap="openExcPanel(o)">{{ $t('riderDelivering.excReport') }}</button>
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

                <button class="act ghost" @tap="cancelCode">{{ $t('riderDelivering.codeCancel') }}</button>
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

            <view class="exc-photos">
                <view class="shot" v-for="(p, i) in excPhotos" :key="i">
                    <image :src="p" mode="aspectFill" @tap="previewExcPhoto(i)" />
                    <text class="del" @tap="excPhotos.splice(i, 1)">×</text>
                </view>
                <view class="shot add" v-if="excPhotos.length < 3" @tap="addExcPhoto">{{ $t('riderDelivering.excAddPhoto') }}</view>
            </view>
            <button class="act" :disabled="excSubmitting" @tap="submitException">{{ $t('riderDelivering.excSubmit') }}</button>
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
import { fetchRiderNav } from '../../api/queries/support';
import { uploadCustomerAsset } from '../../api/mutations/upload';
import { useAuthStore } from '../../stores/auth';
import { useLocaleStore } from '../../stores/locale';
import { classifyLoadError } from '../../utils/load-error';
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
let locTimer: any = null;

const status = (o: any) => o.customFields?.deliveryStatus ?? '';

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
import { groupPickupOrders, needsPickupPhoto as needsPickupPhotoOfCf } from '../../utils/relay';

// 取餐码输入（两段接力防丢餐）：仅第一段已交接（后端生成 handoverCode）的接力单需要
const codeDialog = ref<{ order: any; value: string; resolve: (v: string | null) => void } | null>(null);

function needsCode(o: any) {
    return !!o.customFields?.handoverCode;
}

/** Promise 化输入框：确认返回 4 位码，取消返回 null */
function promptCode(o: any): Promise<string | null> {
    return new Promise<string | null>(resolve => {
        codeDialog.value = { order: o, value: '', resolve };
    });
}

function cancelCode() {
    codeDialog.value?.resolve(null);
/** 自营单（骑手端自营任务）：owned_dispatched 阶段由本骑手取货并送达 */
const isOwned = (o: any) => o.customFields?.hallStatus === 'owned_dispatched';
/** 自营 R1/R2：送到校园交接点即完成本段（不直达学生，无需送达照片） */
const needsHandoverPoint = (o: any) => isOwned(o) && ['R1', 'R2'].includes(o.customFields?.fulfillmentRoute ?? '');
/** 接力单（R1/R2）：第一段送达交接点，第二段从交接点取货 */
const relayOrder = (o: any) => ['R1', 'R2'].includes(String(o.customFields?.fulfillmentRoute ?? ''));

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

onShow(async () => {
    if (!auth.token) {
        return uni.redirectTo({ url: '/pages/login/index?redirect=' + encodeURIComponent('/pkg-rider/pages/rider-delivering') });
    }
    stopTimers();
    buildingMap.value = await fetchBuildingMap().catch(() => ({}));
    await refresh();
    timer = setInterval(refresh, 8000);   // spec §6.2 任务页 8s 轮询
    // plan 2.2 位置上报：配送中每 10s 上报经纬度（gcj02），多任务逐单上报同一位置，失败静默
    reportLocation();
    locTimer = setInterval(reportLocation, 10000);
});
// 与 rider-home 同款：onUnload（redirectTo/navigateBack 离开）与 onHide 都要清定时器，
// onShow 先 stopTimers 防叠加，否则 8s 轮询与 10s 定位上报会在页面销毁后持续泄漏。
function stopTimers() { clearInterval(timer); clearInterval(locTimer); timer = null; locTimer = null; }
onHide(stopTimers);
onUnload(stopTimers);

/** plan 2.2：配送中向平台上报当前位置，用户端订单跟踪可看骑手 Marker */
function reportLocation() {
    const actives = activeOrders.value.filter(o => ['assigned', 'in_progress'].includes(status(o)));
    if (!actives.length) return;
    uni.getLocation({
        type: 'gcj02',
        isHighAccuracy: true,
        success: (res: any) => {
            for (const o of actives) {
                void riderReportLocation(o.id, res.latitude, res.longitude).catch(() => {});
            }
        },
        fail: () => { /* 未授权/定位失败静默跳过，下轮再试 */ },
    });
    // P1-6 交接争议：丢餐/错拿（取货前后都可能发现）
    { key: 'handover_lost', labelKey: 'excHandoverLost', statuses: ['assigned', 'in_progress'] },
    { key: 'handover_wrong', labelKey: 'excHandoverWrong', statuses: ['assigned', 'in_progress'] },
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
/** P1-6 交接取证：滞留升级（≥2 档）或已报异常的争议单，取货必须拍照（后端同样强制） */
function needsPickupPhoto(o: any) {
    return needsPickupPhotoOfCf(o.customFields);
}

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

    busy.value = true;
    try {
        await startTask(o.id, code, o.channelToken);
        uni.showToast({ title: locale.t('riderDelivering.started'), icon: 'none' });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.opFail'), icon: 'none' });
    } finally {
        busy.value = false;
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
            content: locale.t('riderDelivering.codeRefreshedTip').replace('{code}', code),
            showCancel: false,
        });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.codeRefreshFail'), icon: 'none' });
    } finally {
        busy.value = false;
        await refresh();
    }
}

/** 勾选批量送达：一次拍照存证，逐单调 campusDeliverTask（同一照片，各单独立入账分成） */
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
        for (const o of targets) {
            try {
                if (needsHandoverPoint(o)) await ownedArrivedTask(o.id, undefined, undefined, o.channelToken);
                else await deliverTask(o.id, [photo], undefined, o.channelToken, cashMap.get(String(o.id)));
                checked.value.delete(String(o.id));
                ok++;
            } catch { /* 单单失败不阻断其余子单，refresh 后状态如实 */ }
        }
        checked.value = new Set(checked.value);
        uni.showToast({ title: locale.t('riderDelivering.deliveredN').replace('{n}', String(ok)), icon: 'success' });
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

/** 配送导航：拉取本单取货点/收货楼栋坐标（gcj02），有多个目标时先选再调 uni.openLocation */
async function openNav(o: any) {
    try {
        const nav = await fetchRiderNav(o.id);
        const targets: { label: string; lat: number; lng: number; name: string; address: string }[] = [];
        if (nav?.storeLat != null && nav?.storeLng != null) {
            targets.push({
                label: locale.t('riderDelivering.navStore'),
                lat: Number(nav.storeLat),
                lng: Number(nav.storeLng),
                name: nav.storeName || locale.t('riderDelivering.navStore'),
                address: nav.storeAddress || '',
            });
        }
        if (nav?.buildingLat != null && nav?.buildingLng != null) {
            targets.push({
                label: locale.t('riderDelivering.navBuilding'),
                lat: Number(nav.buildingLat),
                lng: Number(nav.buildingLng),
    let photos: string[] | undefined;
    if (needsPickupPhoto(o)) {
        try {
            photos = [await takePhoto()];
        } catch {
            uni.showToast({ title: locale.t('riderDelivering.pickupPhotoRequired'), icon: 'none' });
            return;
        }
    }
                name: nav.buildingName || locale.t('riderDelivering.navBuilding'),
                address: nav.buildingDetail || '',
            });
        }
        if (!targets.length) {
            uni.showToast({ title: locale.t('riderDelivering.navNoAddr'), icon: 'none' });
            return;
        }
        const go = (t: any) => uni.openLocation({
            latitude: t.lat,
            longitude: t.lng,
            name: t.name,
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

            address: t.address,
        });
        if (targets.length === 1) { go(targets[0]); return; }
        uni.showActionSheet({
            itemList: targets.map(t => t.label),
            success: (res: any) => {
                const t = targets[res.tapIndex];
                if (t) go(t);
            },
        });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.navFail'), icon: 'none' });
    }
}

/** P2-6 联系顾客（号码保护）：走 campusRiderCustomerContact，展示 display/callable，
 *  开启号码保护时拿到的是脱敏号或虚拟号；callable 为空表示不可拨（脱敏降级） */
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
        const modalContent = [c.display, maskedTip, tip, c.note || ''].filter(Boolean).join('\n');
        if (c.callable) {
            uni.showModal({
                title: locale.t('riderDelivering.contactTitle'),
                content: modalContent,
                confirmText: locale.t('riderDelivering.contactCall'),
                success: (res: any) => {
                    if (res.confirm) uni.makePhoneCall({ phoneNumber: String(c.callable), fail: () => {} });
                },
            });
        } else {
            uni.showModal({
                title: locale.t('riderDelivering.contactTitle'),
                content: modalContent,
                showCancel: false,
                confirmText: locale.t('riderDelivering.contactKnown'),
            });
        }
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.contactFail'), icon: 'none' });
    }
}

        const cash = await resolveCash(o);   // COD 单先确认实收金额（取消则中止）
        if (cash === null) return;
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
/** 自营 R1/R2：送达校园交接点（订单入厅等待拾光传信者接力，无需送达照片） */
async function ownedArrive(o: any) {
    busy.value = true;
    try {
        await ownedArrivedTask(o.id, undefined, undefined, o.channelToken);
        uni.showToast({ title: locale.t('riderDelivering.deliverHandoverDone'), icon: 'none' });
    } catch (e: any) {
        uni.showToast({ title: e?.response?.errors?.[0]?.message || locale.t('riderDelivering.deliverHandoverFail'), icon: 'none' });
    } finally {
        busy.value = false;
        await refresh();
    }
}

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
.amt { font-size: 26rpx; font-weight: 600; color: #0a8f4d; }
.sub-st { display: block; font-size: 24rpx; color: $text-muted; margin-top: 4rpx; }

/* 单子单操作行 */
.rowops { display: flex; flex-wrap: wrap; gap: 12rpx; padding: 12rpx 0 0 20rpx; }

.code, .addr, .slot, .sla, .urged { display: block; }
.addr { font-size: 30rpx; font-weight: 600; color: $text; margin-top: 8rpx; }
.slot { font-size: 24rpx; color: $text-muted; margin-top: 8rpx; }
.sla { font-size: 24rpx; color: $text-muted; margin-top: 4rpx; }
.urged { font-size: 24rpx; color: #e02020; margin-top: 8rpx; }
.actions { margin-top: 24rpx; display: flex; flex-direction: column; gap: 16rpx; }
.picked, .done, .exc { font-size: 26rpx; color: $text; text-align: center; padding: 8rpx 0; }
.act { background: $brand-color; color: #fff; border-radius: 999rpx; font-size: 30rpx; }
.act.ghost { background: transparent; border: 2rpx solid $text-muted; color: $text-muted; }
.act.small { font-size: 24rpx; padding: 0 24rpx; line-height: 56rpx; min-height: 56rpx; }
.act[disabled] { opacity: .5; }
.extra { margin-top: 16rpx; display: flex; gap: 12rpx; }
.extra .act { flex: 1; }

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
.code-ops { display: flex; gap: 16rpx; }
.code-ops .act { flex: 1; }

/* 全部送达完成态 */
.done-card { display: flex; flex-direction: column; gap: 8rpx; }
.done-hd { font-size: 32rpx; font-weight: 600; color: #0a8f4d; }
.done-row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding: 16rpx 0; border-bottom: 1rpx solid rgba(0, 0, 0, .06); }
.done-zone { font-size: 24rpx; color: $text-muted; }
.done-amt { font-size: 28rpx; font-weight: 600; color: #0a8f4d; }
</style>
.owned-tag { margin-left: 8rpx; font-size: 20rpx; color: #7c3aed; background: rgba(124, 58, 237, .12); padding: 2rpx 12rpx; border-radius: 999rpx; }
/* 实收金额：普通数字，不需要取餐码的宽字距；显式高度避免 uni-input 内层输入框被裁切 */
.cash-input { font-size: 36rpx; letter-spacing: 0; height: 96rpx; line-height: 96rpx; padding: 0 24rpx; }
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

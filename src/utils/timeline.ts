// 履约时间线映射（设计 spec §5.4）——客户订单详情页
//
// 枚举校准（campus-delivery-plugin 实测）：
// - hallStatus（小写）：''（未入厅）/ scheduled（预约待放量）/ pending_merchant（待商户接单出餐）
//   → accepted（商户已接单待出餐）→ 出餐后按承运方分流：
//     merchant_delivering（商户自送第一段）/ owned_pool（自营池等骑手接单）
//     / owned_dispatched（自营骑手已接单送交接点）/ pending_dispatch（待推送外部快递）
//     / third_party（外部快递运输中）/ open（已到交接点，进第二段大厅）
//   → grabbed（第二段骑手已接单）→ deliveryStatus in_progress（已取货）→ delivered
// - deliveryStatus（第二段骑手）：assigned（已指派未取货）→ in_progress → delivered / exception
//
// 勾选口径：done 只表达已经发生的事实（hallStatus / deliveryStatus / handoverAt），
// 未发生的节点一律不打勾；节点集合与顺序按路线与第一段承运方固定，不随状态抖动。

export interface TimelineNode { key: string; label: string; done: boolean }

export interface TimelineOpts {
    /** 下单快照：merchant | owned | external_courier | campus_rider | self_pickup */
    deliveryPlan?: string | null;
    /** 外部快递进度（delivery-gateway state）：pending/accepted/pickup/delivered */
    thirdPartyState?: string | null;
    /** 第一段送达校园交接点时间（商户/自营/外部快递） */
    handoverAt?: string | null;
}

/** 第一段承运方 */
type Carrier = 'merchant' | 'owned' | 'external' | 'campus';

/** 商户已接单（pending_merchant 之后的状态；owned_pool 视为商户未接单/已超时转出） */
const MERCHANT_ACCEPTED = ['accepted', 'merchant_delivering', 'pending_dispatch', 'third_party', 'open', 'grabbed', 'delivered'];
/** 第一段已把货送到校园交接点（进入第二段大厅或更后） */
const LEG1_ARRIVED = ['open', 'grabbed', 'delivered'];

/** deliveryStatus → 进度档位：0 大厅无骑手 / 1 已指派 / 2 已取货 / 3 已送达 */
function deliveryProgress(deliveryStatus: string | null): number {
    switch ((deliveryStatus ?? '').toLowerCase()) {
        case 'assigned': return 1;
        case 'in_progress': return 2;
        case 'delivered': return 3;
        default: return 0;
    }
}

/** 外部快递进度：pending 1 / accepted 2 / pickup 3 / delivered 4 */
function thirdPartyProgress(state: string | null | undefined): number {
    switch ((state ?? '').toLowerCase()) {
        case 'pending': return 1;
        case 'accepted': return 2;
        case 'pickup': return 3;
        case 'delivered': return 4;
        default: return 0;
    }
}

/** 第一段承运方判定：快照 deliveryPlan 优先，R2 兜底外部快递，其余按传信者直送 */
function leg1Carrier(route: string, plan: string): Carrier {
    if (plan === 'external_courier') return 'external';
    if (plan === 'owned') return 'owned';
    if (plan === 'merchant') return 'merchant';
    if (route === 'R2') return 'external';
    return 'campus';
}

/** 一段到底时的承运方文案（接单 / 取货节点） */
function singleLegLabels(route: string, carrier: Carrier): { accept: string; pickup: string } {
    if (carrier === 'external') return { accept: '外部快递接单', pickup: '外部快递已取件' };
    if (carrier === 'owned') return { accept: '邻达帮骑手接单', pickup: '邻达帮骑手已取餐' };
    if (route === 'R5') return { accept: '邻达帮骑手接单', pickup: '邻达帮骑手已取件' };
    return { accept: '拾光传信者接单', pickup: '拾光传信者到店取餐' };
}

/**
 * 时间线：R1/R2 恒两段（第一段到校园交接点 + 第二段拾光传信者上楼），R3 一段到底，
 * R4 到店自取（详情页不展示），R5 跑腿单段。
 */
export function buildTimeline(
    route: string | null,
    hallStatus: string | null,
    deliveryStatus: string | null,
    _leg1Status?: string | null,
    opts?: TimelineOpts,
): TimelineNode[] {
    const rawHs = (hallStatus ?? '').toLowerCase();
    // 预约单未放量：除「已支付」外全部未开始，顺序保持固定
    const scheduled = rawHs === 'scheduled';
    const hs = scheduled ? '' : rawHs;
    const p = scheduled ? 0 : deliveryProgress(deliveryStatus);
    const tp = scheduled ? 0 : thirdPartyProgress(opts?.thirdPartyState);
    const r = (route ?? '').toUpperCase();
    const relay = r === 'R1' || r === 'R2';
    const carrier = leg1Carrier(r, opts?.deliveryPlan ?? '');

    const nodes: TimelineNode[] = [{ key: 'paid', label: '订单已支付', done: true }];
    if (scheduled) nodes.push({ key: 'scheduled', label: '预约单 · 到点前30分钟自动进入配送调度', done: false });

    // 两段接力（R1/R2 且第一段承运方已明确）：第一段 → 交接点 → 第二段传信者
    if (relay && carrier !== 'campus') {
        // deliveryStatus 在同一订单上先后代表第一段自营骑手与第二段传信者，
        // 只有进入第二段阶段（open/grabbed/delivered）后才归第二段使用。
        const leg2Phase = ['open', 'grabbed', 'delivered'].includes(hs);
        const p2 = leg2Phase ? p : 0;
        const leg2Delivered = p2 >= 3 || hs === 'delivered';
        const leg1Arrived = !!opts?.handoverAt
            || LEG1_ARRIVED.includes(hs)
            || (carrier === 'external' && tp >= 4);
        const acceptLabel = carrier === 'merchant'
            ? '商户接单备餐'
            : carrier === 'owned' ? '邻达帮骑手接单（第一段）' : '外部快递接单';
        const arriveLabel = carrier === 'merchant'
            ? '商户已送达校园交接点'
            : carrier === 'owned' ? '邻达帮骑手已送达校园交接点' : '外部快递已送达校园交接点';
        const acceptDone = carrier === 'merchant'
            ? MERCHANT_ACCEPTED.includes(hs)
            : carrier === 'owned' ? (hs === 'owned_dispatched' || leg1Arrived) : (tp >= 2 || leg1Arrived);
        nodes.push(
            { key: 'leg1_accept', label: acceptLabel, done: acceptDone },
            { key: 'leg1_arrive', label: arriveLabel, done: leg1Arrived },
            { key: 'relay_assign', label: '拾光传信者接力接单（第二段）', done: p2 >= 1 || hs === 'grabbed' || leg2Delivered },
            { key: 'relay_pickup', label: '拾光传信者取货（核对交接码）', done: p2 >= 2 || leg2Delivered },
            { key: 'leg2_delivering', label: '第二段 · 配送上楼', done: leg2Delivered },
            { key: 'delivered', label: '已送达', done: leg2Delivered },
        );
        return nodes;
    }

    // 一段到底：R3（自营/外部/传信者）、R1/R2 降级直送、R5 跑腿
    const delivered = p >= 3 || hs === 'delivered';
    const pickedUp = p >= 2 || delivered;
    const assigned = p >= 1 || hs === 'grabbed' || delivered;
    const labels = singleLegLabels(r, carrier);
    const acceptDone = carrier === 'external'
        ? (tp >= 2 || delivered)
        : carrier === 'owned' ? (assigned || hs === 'owned_dispatched' || delivered) : assigned;
    const pickupDone = carrier === 'external' ? (tp >= 3 || delivered) : pickedUp;
    nodes.push(
        { key: 'rider_assign', label: labels.accept, done: acceptDone },
        { key: 'rider_pickup', label: labels.pickup, done: pickupDone },
        { key: 'delivering', label: carrier === 'merchant' ? '商户配送中' : '配送中', done: delivered },
        { key: 'delivered', label: '已送达', done: delivered },
    );
    return nodes;
}

/** 是否已到「无骑手」终态（前端停轮询 + 人工介入提示） */
export function isNoRiderFinal(hallStatus: string | null): boolean {
    return (hallStatus ?? '').toLowerCase() === 'no_rider_final';
}

/** 异常已处置完结终态（plan 3.4：赔付/发券/退单后置 exception_final，前端停轮询 + 展示处理结果） */
export function isExceptionFinal(hallStatus: string | null): boolean {
    return (hallStatus ?? '').toLowerCase() === 'exception_final';
}

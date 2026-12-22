import { describe, expect, it } from 'vitest';
import { buildTimeline, isNoRiderFinal, isExceptionFinal } from '../src/utils/timeline';

// 枚举校准（campus-delivery-plugin 实测）：
// hallStatus 小写 pending_merchant / accepted / merchant_delivering / owned_pool / owned_dispatched
// / third_party / pending_dispatch / open / grabbed / delivered / scheduled
// deliveryStatus assigned / in_progress / delivered
// 勾选口径：done 只表达事实；merchant_accept 等未发生节点不得提前打勾；节点顺序固定不抖动。
describe('buildTimeline', () => {
    it('R1 待商户接单（pending_merchant）→ 商户节点未完成', () => {
        const tl = buildTimeline('R1', 'pending_merchant', null, null, { deliveryPlan: 'merchant' });
        expect(tl.map(n => n.key)).toEqual([
            'paid', 'leg1_accept', 'leg1_arrive', 'relay_assign', 'relay_pickup', 'leg2_delivering', 'delivered',
        ]);
        expect(tl.map(n => n.done)).toEqual([true, false, false, false, false, false, false]);
        expect(tl[1].label).toBe('商户接单备餐');
    });
    it('R1 商户已接单出餐并自送（merchant_delivering）→ 商户节点完成，交接点未完成', () => {
        const tl = buildTimeline('R1', 'merchant_delivering', null, null, { deliveryPlan: 'merchant' });
        expect(tl.map(n => n.done)).toEqual([true, true, false, false, false, false, false]);
        expect(tl[2].label).toBe('商户已送达校园交接点');
    });
    it('R1 已到交接点进第二段大厅（open）→ 第一段完成，接力骑手未接单', () => {
        const tl = buildTimeline('R1', 'open', null, null, { deliveryPlan: 'merchant' });
        expect(tl.map(n => n.done)).toEqual([true, true, true, false, false, false, false]);
    });
    it('R1 自营第一段（deliveryPlan=owned，商户不自送）→ 不出现商户接单节点', () => {
        const tl = buildTimeline('R1', 'owned_pool', null, null, { deliveryPlan: 'owned' });
        expect(tl.map(n => n.done)).toEqual([true, false, false, false, false, false, false]);
        expect(tl[1].label).toBe('邻达帮骑手接单（第一段）');
        const dispatched = buildTimeline('R1', 'owned_dispatched', 'assigned', null, { deliveryPlan: 'owned' });
        expect(dispatched.map(n => n.done)).toEqual([true, true, false, false, false, false, false]);
    });
    it('R1 第二段骑手已接单未取货（grabbed+assigned）→ 接力接单完成，取货未完成', () => {
        const tl = buildTimeline('R1', 'grabbed', 'assigned', null, { deliveryPlan: 'merchant' });
        expect(tl.map(n => n.done)).toEqual([true, true, true, true, false, false, false]);
    });
    it('R1 第二段已取货（in_progress）→ 配送上楼进行中，送达未完成', () => {
        const tl = buildTimeline('R1', 'grabbed', 'in_progress', null, { deliveryPlan: 'merchant' });
        expect(tl.map(n => n.done)).toEqual([true, true, true, true, true, false, false]);
    });
    it('R1 已送达 → 全部完成', () => {
        const tl = buildTimeline('R1', 'grabbed', 'delivered', null, { deliveryPlan: 'merchant' });
        expect(tl.every(n => n.done)).toBe(true);
    });
    it('R1 降级直送（deliveryPlan=campus_rider）→ 只渲染一段五节点', () => {
        const tl = buildTimeline('R1', 'grabbed', 'assigned', null, { deliveryPlan: 'campus_rider' });
        expect(tl.map(n => n.key)).toEqual(['paid', 'rider_assign', 'rider_pickup', 'delivering', 'delivered']);
        expect(tl.map(n => n.done)).toEqual([true, true, false, false, false]);
        expect(tl[1].label).toBe('拾光传信者接单');
    });
    it('R2 外部快递待接单（pending）→ 外部快递节点未完成', () => {
        const tl = buildTimeline('R2', 'third_party', null, null, { deliveryPlan: 'external_courier', thirdPartyState: 'pending' });
        expect(tl.map(n => n.done)).toEqual([true, false, false, false, false, false, false]);
        expect(tl[1].label).toBe('外部快递接单');
        expect(tl[2].label).toBe('外部快递已送达校园交接点');
    });
    it('R2 外部快递已接单（accepted）→ 仅接单节点完成', () => {
        const tl = buildTimeline('R2', 'third_party', null, null, { deliveryPlan: 'external_courier', thirdPartyState: 'accepted' });
        expect(tl.map(n => n.done)).toEqual([true, true, false, false, false, false, false]);
    });
    it('R2 外部快递已到校（delivered）→ 第一段完成，接力段待推进', () => {
        const tl = buildTimeline('R2', 'third_party', null, null, { deliveryPlan: 'external_courier', thirdPartyState: 'delivered' });
        expect(tl.map(n => n.done)).toEqual([true, true, true, false, false, false, false]);
    });
    it('R3 传信者一段到底：大厅无人接单（open）→ 仅支付完成', () => {
        const tl = buildTimeline('R3', 'open', null);
        expect(tl.map(n => n.key)).toEqual(['paid', 'rider_assign', 'rider_pickup', 'delivering', 'delivered']);
        expect(tl.map(n => n.done)).toEqual([true, false, false, false, false]);
        expect(tl[1].label).toBe('拾光传信者接单');
    });
    it('R3 骑手已抢未取餐（assigned）→ 接单完成、取餐未完成', () => {
        const tl = buildTimeline('R3', 'grabbed', 'assigned');
        expect(tl.map(n => n.done)).toEqual([true, true, false, false, false]);
    });
    it('R3 已取餐（in_progress）→ 配送中为当前节点', () => {
        const tl = buildTimeline('R3', 'grabbed', 'in_progress');
        expect(tl.map(n => n.done)).toEqual([true, true, true, false, false]);
    });
    it('R3 外部快递直送 → 按第三方进度推进', () => {
        const accept = buildTimeline('R3', 'third_party', null, null, { deliveryPlan: 'external_courier', thirdPartyState: 'accepted' });
        expect(accept[1].label).toBe('外部快递接单');
        expect(accept.map(n => n.done)).toEqual([true, true, false, false, false]);
        const pickup = buildTimeline('R3', 'third_party', null, null, { deliveryPlan: 'external_courier', thirdPartyState: 'pickup' });
        expect(pickup.map(n => n.done)).toEqual([true, true, true, false, false]);
    });
    it('R3 自营快递直送（deliveryPlan=owned）→ 自营接单节点', () => {
        const tl = buildTimeline('R3', 'owned_dispatched', 'assigned', null, { deliveryPlan: 'owned' });
        expect(tl[1].label).toBe('邻达帮骑手接单');
        expect(tl.map(n => n.done)).toEqual([true, true, false, false, false]);
    });
    it('R5 跑腿单段：骑手接单 → 取件 → 配送 → 送达', () => {
        const tl = buildTimeline('R5', 'grabbed', 'assigned');
        expect(tl).toHaveLength(5);
        expect(tl[1].label).toBe('邻达帮骑手接单');
        expect(tl[2].label).toBe('邻达帮骑手已取件');
    });
    it('预约单（scheduled）→ 已支付 + 预约提示，其余节点均未完成', () => {
        const tl = buildTimeline('R3', 'scheduled', null);
        expect(tl[0]).toEqual({ key: 'paid', label: '订单已支付', done: true });
        expect(tl[1]).toEqual({ key: 'scheduled', label: '预约单 · 到点前30分钟自动进入配送调度', done: false });
        expect(tl.slice(2).every(n => !n.done)).toBe(true);
    });
    it('空入参兜底（下单未支付）', () => {
        const tl = buildTimeline(null, null, null);
        expect(tl.map(n => n.done)).toEqual([true, false, false, false, false]);
    });
});

describe('isNoRiderFinal', () => {
    it('仅匹配 no_rider_final（大小写不敏感）', () => {
        expect(isNoRiderFinal('no_rider_final')).toBe(true);
        expect(isNoRiderFinal('NO_RIDER_FINAL')).toBe(true);
        expect(isNoRiderFinal('open')).toBe(false);
        expect(isNoRiderFinal('grabbed')).toBe(false);
        expect(isNoRiderFinal(null)).toBe(false);
    });
});

describe('isExceptionFinal（plan 3.4 异常处置终态）', () => {
    it('仅匹配 exception_final（大小写不敏感）', () => {
        expect(isExceptionFinal('exception_final')).toBe(true);
        expect(isExceptionFinal('EXCEPTION_FINAL')).toBe(true);
        expect(isExceptionFinal('exception')).toBe(false);
        expect(isExceptionFinal('open')).toBe(false);
        expect(isExceptionFinal(null)).toBe(false);
    });
});

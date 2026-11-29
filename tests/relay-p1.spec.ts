import { describe, expect, it } from 'vitest';
import {
    collectWaveOrderIds,
    groupOwnedWaves,
    groupPickupOrders,
    isRelayWaiting,
    needsPickupPhoto,
} from '../src/utils/relay';

const order = (id: number, cf: any = {}, extra: any = {}) => ({ id, customFields: cf, ...extra });

describe('P1-4 第一段波次分组', () => {
    it('同 routeGroupId ≥2 单成波次；无组 id / 单条不成组', () => {
        const waves = groupOwnedWaves([
            order(1, { routeGroupId: 'wave-a' }),
            order(2, { routeGroupId: 'wave-a' }),
            order(3, { routeGroupId: 'wave-b' }),
            order(4, {}),
        ]);
        expect(waves).toHaveLength(1);
        expect(waves[0].gid).toBe('wave-a');
        expect(waves[0].list.map(o => o.id)).toEqual([1, 2]);
    });

    it('collectWaveOrderIds：把组内单从普通列表剔除', () => {
        const ids = collectWaveOrderIds([
            { list: [order(1), order(2)] },
            { list: [order(5)] },
        ]);
        expect([...ids].sort()).toEqual(['1', '2', '5']);
    });
});

describe('P1-3 批量取货分组', () => {
    const relay = (id: number, point: string, status = 'assigned', token = 't1') =>
        order(id, { deliveryStatus: status, fulfillmentRoute: 'R1', handoverPointName: point }, {
            channelToken: token, channelName: '一食堂',
        });

    it('同渠道同交接点的待取货接力单聚合，≥2 单才返回', () => {
        const groups = groupPickupOrders([
            relay(1, '东门'),
            relay(2, ' 东门 '),
            relay(3, '西门'),
        ]);
        expect(groups).toHaveLength(1);
        expect(groups[0].point).toBe('东门');
        expect(groups[0].orders.map(o => o.id)).toEqual([1, 2]);
        expect(groups[0].channelName).toBe('一食堂');
        // minCount 可调：按 3 单聚合时该组不再展示
        expect(groupPickupOrders([relay(1, '东门'), relay(2, '东门')], 3)).toHaveLength(0);
    });

    it('不同渠道/非待取货/非接力单不混组', () => {
        const groups = groupPickupOrders([
            relay(1, '东门', 'assigned', 't1'),
            relay(2, '东门', 'assigned', 't2'),
            relay(3, '东门', 'in_progress', 't1'),
            order(4, { deliveryStatus: 'assigned', fulfillmentRoute: 'R3', handoverPointName: '东门' }),
        ]);
        expect(groups).toHaveLength(0);
    });

    it('无交接点名称按「交接点」兜底分组', () => {
        const groups = groupPickupOrders([
            order(1, { deliveryStatus: 'assigned', fulfillmentRoute: 'R2' }),
            order(2, { deliveryStatus: 'assigned', fulfillmentRoute: 'R2' }),
        ]);
        expect(groups).toHaveLength(1);
        expect(groups[0].point).toBe('交接点');
    });
});

describe('P1-6 交接取证', () => {
    it('滞留升级 ≥2 档或已报异常 → 取货强制拍照', () => {
        expect(needsPickupPhoto({ relayStaleLevel: 2 })).toBe(true);
        expect(needsPickupPhoto({ relayStaleLevel: 1 })).toBe(false);
        expect(needsPickupPhoto({ exceptionReportedAt: new Date() })).toBe(true);
        expect(needsPickupPhoto({})).toBe(false);
        expect(needsPickupPhoto(null)).toBe(false);
    });
});

describe('P1-5 用户端「接力中」判定', () => {
    const cf = { fulfillmentRoute: 'R1', handoverAt: new Date().toISOString() };

    it('货已到交接点且无骑手 → 接力中', () => {
        expect(isRelayWaiting(cf, false, false)).toBe(true);
        expect(isRelayWaiting({ ...cf, fulfillmentRoute: 'R2' }, false, false)).toBe(true);
    });

    it('已有骑手 / 已终态 / 非接力路线 / 未到交接点 → 不展示接力中', () => {
        expect(isRelayWaiting(cf, true, false)).toBe(false);
        expect(isRelayWaiting(cf, false, true)).toBe(false);
        expect(isRelayWaiting({ ...cf, fulfillmentRoute: 'R3' }, false, false)).toBe(false);
        expect(isRelayWaiting({ fulfillmentRoute: 'R1' }, false, false)).toBe(false);
    });
});

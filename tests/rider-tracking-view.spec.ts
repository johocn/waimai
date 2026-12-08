import { describe, expect, it } from 'vitest';
import {
    appendTrackPoint,
    deriveCanUrge,
    deriveEtaView,
    deriveMapCenter,
    deriveMapScale,
    deriveSteps,
    deriveTerminal,
    formatDistance,
    updatedAgo,
} from '../src/utils/rider-tracking-view';

const snap = (over: any = {}) => ({
    statusKey: 'delivering',
    statusText: '配送中',
    eta: { minutes: 12, overdueMinutes: 0, source: 'rider' },
    flags: { canUrge: true, isTerminal: false, isDelayed: false },
    timeline: [],
    ...over,
});

describe('deriveTerminal：终态判定', () => {
    it.each([
        ['cancelled', 'Cancelled'],
        ['delivered', 'Delivered'],
        ['exception', 'ExceptionPending'],
        ['exception_done', 'ExceptionDone'],
        ['no_rider', 'NoRider'],
        ['delivering', ''],
        ['pending_rider', ''],
    ])('投影 statusKey=%s → %s', (key, expected) => {
        expect(deriveTerminal(snap({ statusKey: key }), 'PaymentSettled', 'in_progress', 'grabbed')).toBe(expected);
    });

    it('无投影时按旧字段兜底：取消/送达/异常/无骑手', () => {
        expect(deriveTerminal(null, 'Cancelled', 'in_progress', 'grabbed')).toBe('Cancelled');
        expect(deriveTerminal(null, 'PaymentSettled', 'delivered', 'grabbed')).toBe('Delivered');
        expect(deriveTerminal(null, 'PaymentSettled', 'exception', 'exception_final')).toBe('ExceptionDone');
        expect(deriveTerminal(null, 'PaymentSettled', 'exception', 'exception_pending')).toBe('ExceptionPending');
        expect(deriveTerminal(null, 'PaymentSettled', 'assigned', 'no_rider_final')).toBe('NoRider');
        expect(deriveTerminal(null, 'PaymentSettled', 'assigned', 'open')).toBe('');
    });
});

describe('deriveEtaView：ETA 展示优先级', () => {
    const base = { terminal: '', relayWaiting: false, riderEtaMinutes: null, hasRider: false } as any;

    it('终态优先显示终态文案', () => {
        expect(deriveEtaView({ ...base, snapshot: snap({ flags: { isTerminal: true } }) })).toEqual({ kind: 'terminal' });
        expect(deriveEtaView({ ...base, terminal: 'Delivered' })).toEqual({ kind: 'terminal' });
    });

    it('超时优先于剩余分钟', () => {
        expect(
            deriveEtaView({
                ...base,
                snapshot: snap({
                    eta: { minutes: 3, overdueMinutes: 12, source: 'promised' },
                    flags: { canUrge: true, isTerminal: false, isDelayed: true },
                }),
            }),
        ).toEqual({ kind: 'overdue', minutes: 12 });
    });

    it('骑手/承诺来源按剩余分钟展示，0 分钟为即将送达', () => {
        expect(deriveEtaView({ ...base, snapshot: snap() })).toEqual({ kind: 'minutes', minutes: 12 });
        expect(
            deriveEtaView({
                ...base,
                snapshot: snap({ eta: { minutes: 0, overdueMinutes: 0, source: 'promised' } }),
            }),
        ).toEqual({ kind: 'soon' });
    });

    it('投影来源为 none 时回落到旧骑手 ETA', () => {
        expect(
            deriveEtaView({
                ...base,
                snapshot: snap({ eta: { minutes: 0, overdueMinutes: 0, source: 'none' } }),
                riderEtaMinutes: 8,
                hasRider: true,
            }),
        ).toEqual({ kind: 'minutes', minutes: 8 });
    });

    it('无投影：接力中 / 等待骑手 / 匹配骑手', () => {
        expect(deriveEtaView({ ...base, relayWaiting: true })).toEqual({ kind: 'relay' });
        expect(deriveEtaView({ ...base, hasRider: true, riderEtaMinutes: null })).toEqual({ kind: 'waiting' });
        expect(deriveEtaView({ ...base })).toEqual({ kind: 'matching' });
    });

    it('旧骑手 ETA=0 → 即将送达', () => {
        expect(deriveEtaView({ ...base, hasRider: true, riderEtaMinutes: 0 })).toEqual({ kind: 'soon' });
    });
});

describe('deriveCanUrge：催单按钮', () => {
    it('投影 flags 优先', () => {
        expect(deriveCanUrge(snap({ flags: { canUrge: true } }), '', 'in_progress')).toBe(true);
        expect(deriveCanUrge(snap({ flags: { canUrge: false } }), '', 'in_progress')).toBe(false);
    });

    it('无投影：仅 assigned/in_progress 可催，终态不可催', () => {
        expect(deriveCanUrge(null, '', 'assigned')).toBe(true);
        expect(deriveCanUrge(null, '', 'in_progress')).toBe(true);
        expect(deriveCanUrge(null, '', 'delivered')).toBe(false);
        expect(deriveCanUrge(null, 'Delivered', 'delivered')).toBe(false);
    });
});

describe('deriveSteps：时间线', () => {
    it('R1/R2 两段节点，labelKey 与 done/active 原样透传', () => {
        const steps = deriveSteps(
            snap({
                timeline: [
                    { key: 'placed', label: '下单成功', done: true, active: false },
                    { key: 'leg1_arrive', label: '第一段送达交接点', done: true, active: false },
                    { key: 'handover', label: '接力骑手取货', done: false, active: true },
                ],
            }),
            'assigned',
        );
        expect(steps.map(s => s.key)).toEqual(['placed', 'leg1_arrive', 'handover']);
        expect(steps[1].labelKey).toBe('stepLeg1');
        expect(steps[2].active).toBe(true);
    });

    it('未知节点 key 直接使用后端 label', () => {
        const steps = deriveSteps(snap({ timeline: [{ key: 'new_node', label: '新节点', done: false, active: true }] }), '');
        expect(steps[0]).toMatchObject({ key: 'new_node', label: '新节点', labelKey: undefined, active: true });
    });

    it('无投影时按 deliveryStatus 回退旧四节点', () => {
        const assigned = deriveSteps(null, 'assigned');
        expect(assigned.map(s => s.key)).toEqual(['assigned', 'picked', 'delivering', 'delivered']);
        expect(assigned[0]).toMatchObject({ labelKey: 'timelineAssigned', done: true, active: true });

        const progress = deriveSteps(null, 'in_progress');
        expect(progress.map(s => s.done)).toEqual([true, true, false, false]);
        expect(progress[2].active).toBe(true);

        const delivered = deriveSteps(null, 'delivered');
        expect(delivered.every(s => s.done)).toBe(true);
    });
});

describe('距离与更新时间', () => {
    it('距离格式：米 / 千米保留 1 位', () => {
        expect(formatDistance(850)).toBe('850 m');
        expect(formatDistance(2350)).toBe('2.4 km');
        expect(formatDistance(0)).toBe('0 m');
        expect(formatDistance(null)).toBe('');
        expect(formatDistance(undefined)).toBe('');
    });

    it('更新时间：<5s 为刚刚，否则返回秒数；从未更新为 null', () => {
        expect(updatedAgo(10_000, 7_000)).toEqual({ just: true, seconds: 3 });
        expect(updatedAgo(22_000, 10_000)).toEqual({ just: false, seconds: 12 });
        expect(updatedAgo(10_000, 0)).toBeNull();
    });
});

describe('地图缩放与中心点', () => {
    it('缩放档位边界', () => {
        expect(deriveMapScale(null)).toBe(16);
        expect(deriveMapScale(399)).toBe(17);
        expect(deriveMapScale(400)).toBe(16);
        expect(deriveMapScale(1199)).toBe(16);
        expect(deriveMapScale(1200)).toBe(14);
        expect(deriveMapScale(3000)).toBe(12);
    });

    it('两点取中点并向南偏移（纬度变小），经度不变', () => {
        const mid = deriveMapCenter({ lat: 30.0, lng: 120.0 }, { lat: 30.01, lng: 120.02 }, 16);
        expect(mid.lng).toBeCloseTo(120.01, 6);
        expect(mid.lat).toBeLessThan(30.005);
        expect(mid.lat).toBeGreaterThan(30.0);
    });

    it('单点与无点兜底', () => {
        const onlyLoc = deriveMapCenter({ lat: 30, lng: 120 }, null, 16);
        expect(onlyLoc.lng).toBe(120);
        expect(onlyLoc.lat).toBeLessThan(30);
        // 完全无坐标时仍按抽屉遮挡偏移（页面本身不渲染地图）
        const empty = deriveMapCenter(null, null, 16);
        expect(empty.lng).toBe(0);
        expect(empty.lat).toBeLessThan(0);
    });
});

describe('appendTrackPoint：轨迹去抖与上限', () => {
    it('首点直接记录', () => {
        const points: any[] = [];
        appendTrackPoint(points, { lat: 30, lng: 120 });
        expect(points).toEqual([{ latitude: 30, longitude: 120 }]);
    });

    it('位移 ≤8m 不记录，>8m 记录', () => {
        const points = [{ latitude: 30, longitude: 120 }];
        appendTrackPoint(points, { lat: 30.00005, lng: 120 }); // 约 5.6m
        expect(points).toHaveLength(1);
        appendTrackPoint(points, { lat: 30.0002, lng: 120 }); // 约 22m
        expect(points).toHaveLength(2);
    });

    it('最多保留 60 个点，超出丢弃最早点', () => {
        const points: any[] = [];
        for (let i = 0; i < 65; i++) {
            appendTrackPoint(points, { lat: 30 + i * 0.001, lng: 120 });
        }
        expect(points).toHaveLength(60);
        expect(points[0].latitude).toBeCloseTo(30.005, 6);
    });
});

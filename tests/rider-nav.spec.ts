import { describe, expect, it } from 'vitest';
import {
    buildQqFullNavUrl,
    isRouteUsable,
    pickCurrentRouteStop,
    pickGroupNavOrder,
    pickGroupNavTarget,
    trackMapView,
} from '../src/modules/nav';

const labels = { store: '取货店铺', handover: '交接点', building: '收货楼栋' };
const r3 = {
    fulfillmentRoute: 'R3',
    leg: 1,
    deliveryStatus: 'assigned',
    storeName: '一食堂',
    storeLat: 30,
    storeLng: 120,
    buildingName: '3 号楼',
    buildingLat: 30.01,
    buildingLng: 120.01,
};
const handover = {
    handoverPointName: '东门交接点',
    handoverPointLat: 30.005,
    handoverPointLng: 120.005,
};

function order(status: string, id: number) {
    return { id, customFields: { deliveryStatus: status } };
}

describe('pickGroupNavOrder', () => {
    it('优先未取货（assigned）子单，即使它排在后面', () => {
        const picked = pickGroupNavOrder([order('delivered', 1), order('in_progress', 2), order('assigned', 3)]);
        expect(picked?.id).toBe(3);
    });

    it('无未取货时取第一张在途单', () => {
        const picked = pickGroupNavOrder([order('delivered', 1), order('in_progress', 2), order('in_progress', 3)]);
        expect(picked?.id).toBe(2);
    });

    it('全部终态时返回 null', () => {
        expect(pickGroupNavOrder([order('delivered', 1), order('exception', 2)])).toBeNull();
        expect(pickGroupNavOrder([])).toBeNull();
    });
});

describe('buildQqFullNavUrl', () => {
    it('R3 未取货：目标楼栋 + 店铺为唯一途经点', () => {
        const url = buildQqFullNavUrl(r3, 'KEY', labels);
        expect(url).toContain('tocoord=30.01,120.01');
        expect(url).toContain(`to=${encodeURIComponent('3 号楼')}`);
        expect(url).toContain('viacoord=30,120');
        expect(url).toContain(`via=${encodeURIComponent('一食堂')}`);
        expect(url).toContain('referer=KEY');
    });

    it('已取货（in_progress）：只导航到楼栋，不再带途经点', () => {
        const url = buildQqFullNavUrl({ ...r3, deliveryStatus: 'in_progress' }, 'KEY', labels);
        expect(url).toContain('tocoord=30.01,120.01');
        expect(url).not.toContain('via=');
    });

    it('R1 第一段：送达交接点，店铺作为途经点', () => {
        const url = buildQqFullNavUrl({ ...r3, ...handover, fulfillmentRoute: 'R1', deliveryStatus: 'assigned' }, 'KEY', labels);
        expect(url).toContain('tocoord=30.005,120.005');
        expect(url).toContain(`to=${encodeURIComponent('东门交接点')}`);
        expect(url).toContain('viacoord=30,120');
    });

    it('R1 第二段：从交接点取货送达楼栋', () => {
        const url = buildQqFullNavUrl({ ...r3, ...handover, fulfillmentRoute: 'R1', leg: 2 }, 'KEY', labels);
        expect(url).toContain('tocoord=30.01,120.01');
        expect(url).toContain('viacoord=30.005,120.005');
    });

    it('缺目标点坐标 / 缺 Key 时返回空串（调用方提示并保留逐段导航）', () => {
        expect(buildQqFullNavUrl({ ...r3, buildingLat: null }, 'KEY', labels)).toBe('');
        expect(buildQqFullNavUrl(r3, '', labels)).toBe('');
    });

    it('缺失名称时用 i18n 兜底文案', () => {
        const url = buildQqFullNavUrl({ ...r3, buildingName: null, storeName: null }, 'KEY', labels);
        expect(url).toContain(encodeURIComponent('收货楼栋'));
        expect(url).toContain(encodeURIComponent('取货店铺'));
    });

    it('传入骑手定位时带上 from/fromcoord（H5 起点兜底）', () => {
        const url = buildQqFullNavUrl(r3, 'KEY', labels, { lat: 29.9, lng: 119.9, name: '我的位置' });
        expect(url).toContain('fromcoord=29.9,119.9');
        expect(url).toContain(`from=${encodeURIComponent('我的位置')}`);
        // 起点不能顶掉途经点与终点
        expect(url).toContain('tocoord=30.01,120.01');
        expect(url).toContain('viacoord=30,120');
        expect(buildQqFullNavUrl(r3, 'KEY', labels)).not.toContain('fromcoord=');
    });
});

describe('pickCurrentRouteStop', () => {
    const stops = [{ seq: 1 }, { seq: 2 }, { seq: 3 }];

    it('正常取当前站', () => {
        expect(pickCurrentRouteStop(stops, 1)?.seq).toBe(2);
    });

    it('站点减少后索引越界回退到最后一站', () => {
        expect(pickCurrentRouteStop(stops, 9)?.seq).toBe(3);
    });

    it('空列表返回 null，非法索引回退第一站', () => {
        expect(pickCurrentRouteStop([], 2)).toBeNull();
        expect(pickCurrentRouteStop(stops, -3)?.seq).toBe(1);
        expect(pickCurrentRouteStop(stops, NaN)?.seq).toBe(1);
    });
});

describe('isRouteUsable（组卡导航复用路线的前置校验）', () => {
    const plan = { stops: [{ seq: 1 }] };

    it('同组且至少一站时可用', () => {
        expect(isRouteUsable(plan, 'g1', 'g1')).toBe(true);
    });

    it('跨组不可用，避免切换组时串用上一组站点', () => {
        expect(isRouteUsable(plan, 'g1', 'g2')).toBe(false);
    });

    it('空站点 / 无结果 / 空组 id 均不可用', () => {
        expect(isRouteUsable({ stops: [] }, 'g1', 'g1')).toBe(false);
        expect(isRouteUsable(null, '', '')).toBe(false);
        expect(isRouteUsable(plan, '', '')).toBe(false);
    });
});

describe('pickGroupNavTarget（组卡导航目标选择）', () => {
    const plan = { stops: [{ seq: 1, name: 'A 店' }, { seq: 2, name: '3 号楼' }] };

    it('路线可用时导航到当前站，索引越界回退最后一站', () => {
        expect(pickGroupNavTarget(plan, 'g1', 'g1', 0, [order('assigned', 9)]))
            .toEqual({ kind: 'stop', stop: plan.stops[0] });
        expect(pickGroupNavTarget(plan, 'g1', 'g1', 5, [order('assigned', 9)]))
            .toMatchObject({ kind: 'stop', stop: { seq: 2 } });
    });

    it('跨组时退化为单子单导航（未取货优先），不串用路线', () => {
        expect(pickGroupNavTarget(plan, 'g1', 'g2', 0, [order('in_progress', 2), order('assigned', 3)]))
            .toMatchObject({ kind: 'order', order: { id: 3 } });
    });

    it('路线为空（规划失败）时退化为单子单导航', () => {
        expect(pickGroupNavTarget({ stops: [] }, 'g1', 'g1', 0, [order('in_progress', 2)]))
            .toMatchObject({ kind: 'order', order: { id: 2 } });
    });

    it('路线与子单都不可用时返回 null（调用方不导航）', () => {
        expect(pickGroupNavTarget(null, '', 'g1', 0, [])).toBeNull();
        expect(pickGroupNavTarget(plan, 'g1', 'g2', 0, [])).toBeNull();
    });
});

describe('trackMapView（全程路线地图视野）', () => {
    it('空 / 全非法坐标返回 null', () => {
        expect(trackMapView([])).toBeNull();
        expect(trackMapView(null)).toBeNull();
        expect(trackMapView([{ lat: NaN, lng: 120 }])).toBeNull();
    });

    it('单点：中心即该点，街区级视野', () => {
        expect(trackMapView([{ lat: 30, lng: 120 }])).toEqual({ lat: 30, lng: 120, scale: 16 });
    });

    it('多点：取包围盒中心，跨度越大缩放越小', () => {
        const near = trackMapView([
            { lat: 30, lng: 120 },
            { lat: 30.002, lng: 120.002 },
        ])!;
        expect(near.lat).toBeCloseTo(30.001, 6);
        expect(near.lng).toBeCloseTo(120.001, 6);
        expect(near.scale).toBe(16);

        const far = trackMapView([
            { lat: 30, lng: 120 },
            { lat: 30.1, lng: 120.1 },
        ])!;
        // 0.1° 纬度 ≈ 11.1km → scale 11
        expect(far.lat).toBeCloseTo(30.05, 6);
        expect(far.lng).toBeCloseTo(120.05, 6);
        expect(far.scale).toBe(11);
    });

    it('忽略非法点，只用有效点计算', () => {
        const view = trackMapView([
            { lat: 30, lng: 120 },
            { lat: Infinity, lng: 120 },
            { lat: 30.04, lng: 120.04 },
        ])!;
        expect(view.lat).toBeCloseTo(30.02, 6);
        expect(view.lng).toBeCloseTo(120.02, 6);
    });
});

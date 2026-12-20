import { describe, it, expect } from 'vitest';
import { pickMarkCenter, isValidPoint, MARK_DEFAULT_CENTER } from '../src/utils/geo';

/** 标注送达点初始中心：优先级 = 上次标注 → 收货地址 → 配送目标(店铺) → 当前定位 → 默认 */
describe('pickMarkCenter', () => {
    it('按优先级选第一个可用坐标', () => {
        const r = pickMarkCenter([
            { source: 'address', point: { lat: 43.8, lng: 125.3 } },
            { source: 'target', point: { lat: 43.9, lng: 125.4 } },
        ]);
        expect(r.source).toBe('address');
        expect(r.point).toEqual({ lat: 43.8, lng: 125.3 });
    });

    it('地址解析失败时回落到配送目标(店铺)', () => {
        const r = pickMarkCenter([
            { source: 'address', point: null },
            { source: 'target', point: { lat: 43.9, lng: 125.4 } },
            { source: 'position', point: { lat: 43.7, lng: 125.2 } },
        ]);
        expect(r.source).toBe('target');
    });

    it('店铺也没有时用当前定位', () => {
        const r = pickMarkCenter([
            { source: 'target', point: null },
            { source: 'position', point: { lat: 43.7, lng: 125.2 } },
        ]);
        expect(r.source).toBe('position');
        expect(r.point).toEqual({ lat: 43.7, lng: 125.2 });
    });

    it('全部缺失时退到默认中心（不返回空，避免地图白屏）', () => {
        const r = pickMarkCenter([{ source: 'address', point: null }, { source: 'position', point: undefined }]);
        expect(r.source).toBe('default');
        expect(r.point).toEqual(MARK_DEFAULT_CENTER);
    });

    it('跳过非法坐标（NaN / 越界 / 0,0）', () => {
        const r = pickMarkCenter([
            { source: 'address', point: { lat: NaN, lng: 125 } },
            { source: 'target', point: { lat: 200, lng: 125 } },
            { source: 'position', point: { lat: 0, lng: 0 } },
        ]);
        expect(r.source).toBe('default');
    });
});

describe('isValidPoint', () => {
    it('正常 gcj02 坐标有效', () => {
        expect(isValidPoint({ lat: 43.82, lng: 125.32 })).toBe(true);
        expect(isValidPoint({ lat: '43.82', lng: '125.32' } as any)).toBe(true);
    });
    it('缺字段/0,0/越界无效', () => {
        expect(isValidPoint(null)).toBe(false);
        expect(isValidPoint({ lat: 0, lng: 0 })).toBe(false);
        expect(isValidPoint({ lat: 91, lng: 20 })).toBe(false);
        expect(isValidPoint({ lat: 43, lng: 181 })).toBe(false);
    });
});

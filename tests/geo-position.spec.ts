import { afterEach, describe, expect, it, vi } from 'vitest';
import { findNearestByPosition, getCurrentPosition, getCurrentPositionDetailed } from '../src/utils/geo';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('findNearestByPosition（按定位就近选择）', () => {
    const pos = { lat: 43.86, lng: 125.32 };
    const buildings = [
        { id: '1', name: '1号楼', lat: 43.87, lng: 125.33 },
        { id: '2', name: '2号楼', lat: 43.8605, lng: 125.3205 },
        { id: '3', name: '无坐标楼', lat: null, lng: null },
    ];
    it('跨分区取最近且有坐标的楼栋', () => {
        expect(findNearestByPosition(pos, buildings)?.item.id).toBe('2');
    });
    it('无定位或全部缺坐标返回 null', () => {
        expect(findNearestByPosition(null, buildings)).toBeNull();
        expect(findNearestByPosition(pos, [{ id: 'x', lat: null, lng: null }])).toBeNull();
    });
});

describe('getCurrentPosition（并发共享定位）', () => {
    it('首页距离排序与导航同时定位时只调用一次 uni.getLocation', async () => {
        const getLocation = vi.fn((opts: any) => {
            setTimeout(() => opts.success({ latitude: 43.86, longitude: 125.32, accuracy: 3000 }), 20);
        });
        vi.stubGlobal('uni', {
            getLocation,
            getStorageSync: vi.fn(() => null),
            setStorageSync: vi.fn(),
            removeStorageSync: vi.fn(),
        });
        const [a, b] = await Promise.all([getCurrentPosition(true), getCurrentPosition(true)]);
        expect(getLocation).toHaveBeenCalledTimes(1);
        expect(a).toEqual({ lat: 43.86, lng: 125.32, accuracy: 3000 });
        expect(b).toEqual(a);
    });

    it('定位权限被拒时返回 denied 原因，供首页引导手动选择或去授权', async () => {
        vi.stubGlobal('uni', {
            getLocation: vi.fn((opts: any) => opts.fail({ errMsg: 'getLocation:fail auth deny' })),
            getStorageSync: vi.fn(() => null),
            setStorageSync: vi.fn(),
            removeStorageSync: vi.fn(),
        });
        const res = await getCurrentPositionDetailed(true);
        expect(res.point).toBeNull();
        expect(res.reason).toBe('denied');
    });

    it('定位成功时 reason 为空', async () => {
        vi.stubGlobal('uni', {
            getLocation: vi.fn((opts: any) => opts.success({ latitude: 43.86, longitude: 125.32, accuracy: 80 })),
            getStorageSync: vi.fn(() => null),
            setStorageSync: vi.fn(),
            removeStorageSync: vi.fn(),
        });
        const res = await getCurrentPositionDetailed(true);
        expect(res.reason).toBeNull();
        expect(res.point).toEqual({ lat: 43.86, lng: 125.32, accuracy: 80 });
    });
});

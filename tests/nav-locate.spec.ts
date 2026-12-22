import { describe, expect, it, vi } from 'vitest';
import {
    buildLocateSteps,
    classifyLocateError,
    isOutOfChina,
    isValidLatLng,
    readNavCache,
    runLocateChain,
    toGeoPoint,
    wgs84ToGcj02,
} from '../src/modules/nav';

describe('坐标校验与纠偏', () => {
    it('缺失/空串/非数字/(0,0)/越界一律无效（避免把骑手导到海里）', () => {
        expect(isValidLatLng(30, 120)).toBe(true);
        expect(isValidLatLng(null, 120)).toBe(false);
        expect(isValidLatLng('', '')).toBe(false);
        expect(isValidLatLng('abc', 120)).toBe(false);
        expect(isValidLatLng(0, 0)).toBe(false);
        expect(isValidLatLng(91, 120)).toBe(false);
        expect(isValidLatLng(30, 181)).toBe(false);
    });

    it('toGeoPoint 保留精度，非法入参返回 null', () => {
        expect(toGeoPoint({ lat: '30.5', lng: 120.5, accuracy: 12 })).toEqual({ lat: 30.5, lng: 120.5, accuracy: 12 });
        expect(toGeoPoint({ lat: null, lng: 120 })).toBeNull();
    });

    it('wgs84→gcj02：国内坐标按国内偏移量纠偏（百米级）', () => {
        const wgs = { lat: 39.915, lng: 116.404 };
        const gcj = wgs84ToGcj02(wgs);
        expect(gcj.lat).not.toBe(wgs.lat);
        expect(gcj.lng).not.toBe(wgs.lng);
        expect(Math.abs(gcj.lat - wgs.lat)).toBeGreaterThan(0.0005);
        expect(Math.abs(gcj.lng - wgs.lng)).toBeGreaterThan(0.001);
        expect(Math.abs(gcj.lng - wgs.lng)).toBeLessThan(0.02);
    });

    it('境外坐标不纠偏（算法只适用于中国大陆）', () => {
        expect(isOutOfChina(35.68, 139.69)).toBe(true);
        const tokyo = { lat: 35.68, lng: 139.69 };
        expect(wgs84ToGcj02(tokyo)).toEqual(tokyo);
    });
});

describe('buildLocateSteps（五级兜底顺序）', () => {
    const probe = () => null;

    it('按 cache→微信 JS-SDK→浏览器→uni→后端→交接点→地址编码 排列', () => {
        const steps = buildLocateSteps({
            cache: probe,
            wxJssdk: probe,
            browser: probe,
            uni: probe,
            backend: probe,
            fallback: probe,
            geocode: probe,
        });
        expect(steps.map(s => s.source)).toEqual(['cache', 'wx-jssdk', 'browser', 'uni', 'backend', 'fallback', 'geocode']);
    });

    it('缺失的探针自动跳过；useCache=false 时不用缓存', () => {
        expect(buildLocateSteps({ uni: probe, backend: probe }).map(s => s.source)).toEqual(['uni', 'backend']);
        expect(buildLocateSteps({ cache: probe, uni: probe }, false).map(s => s.source)).toEqual(['uni']);
    });

    it('只有设备定位可写缓存，近似点不写（否则会污染后续导航起点）', () => {
        const steps = buildLocateSteps({ browser: probe, uni: probe, backend: probe, fallback: probe, geocode: probe });
        const cacheable = steps.filter(s => s.cacheable).map(s => s.source);
        expect(cacheable).toEqual(['browser', 'uni']);
        expect(steps.find(s => s.source === 'browser')?.coord).toBe('wgs84');
        expect(steps.filter(s => s.approximate).map(s => s.source)).toEqual(['backend', 'fallback', 'geocode']);
    });
});

describe('runLocateChain（降级链执行）', () => {
    it('第一个有效坐标即返回，不再调用后面的探针', async () => {
        const later = vi.fn(() => ({ lat: 31, lng: 121 }));
        const res = await runLocateChain([
            { source: 'cache', probe: () => ({ lat: 30, lng: 120 }) },
            { source: 'uni', probe: later },
        ]);
        expect(res.point).toMatchObject({ lat: 30, lng: 120, source: 'cache', approximate: false });
        expect(later).not.toHaveBeenCalled();
    });

    it('返回 null / 非法坐标视为失败，继续下一级', async () => {
        const res = await runLocateChain([
            { source: 'wx-jssdk', probe: () => null },
            { source: 'browser', probe: () => ({ lat: 0, lng: 0 }) },
            { source: 'uni', probe: () => ({ lat: 30.1, lng: 120.1 }) },
        ]);
        expect(res.point).toMatchObject({ lat: 30.1, lng: 120.1, source: 'uni' });
        expect(res.attempts.map(a => [a.source, a.ok, a.reason])).toEqual([
            ['wx-jssdk', false, 'empty'],
            ['browser', false, 'empty'],
            ['uni', true, undefined],
        ]);
    });

    it('浏览器 wgs84 结果自动纠偏到 gcj02', async () => {
        const res = await runLocateChain([
            { source: 'browser', probe: () => ({ lat: 39.915, lng: 116.404 }), coord: 'wgs84' },
        ]);
        expect(res.point!.lat).not.toBe(39.915);
        expect(res.point!.lng).not.toBe(116.404);
    });

    it('单级超时后继续降级，不无限等待', async () => {
        const res = await runLocateChain([
            { source: 'wx-jssdk', probe: () => new Promise<never>(() => {}) },
            { source: 'uni', probe: () => ({ lat: 30, lng: 120 }) },
        ], { timeoutMs: 200, budgetMs: 2000 });
        expect(res.point?.source).toBe('uni');
        expect(res.attempts[0]).toMatchObject({ source: 'wx-jssdk', ok: false, reason: 'timeout' });
    });

    it('总预算耗尽后设备级不再发起，但锚点级（取货点/交接点）必须执行', async () => {
        const later = vi.fn(() => ({ lat: 30, lng: 120 }));
        const anchor = vi.fn(() => ({ lat: 43.82, lng: 125.32 }));
        const res = await runLocateChain([
            { source: 'cache', probe: () => new Promise<never>(() => {}) },
            { source: 'uni', probe: later },
            { source: 'fallback', probe: anchor, approximate: true, anchor: true },
        ], { timeoutMs: 300, budgetMs: 100 });
        // 设备级被预算拦住，锚点级仍然兜底成功（历史 bug：全被跳过 → 导航起点为空）
        expect(later).not.toHaveBeenCalled();
        expect(anchor).toHaveBeenCalled();
        expect(res.point).toMatchObject({ lat: 43.82, lng: 125.32, source: 'fallback', approximate: true });
        expect(res.attempts.map(a => a.reason)).toContain('budget');
    });

    it('全部失败返回 null，attempts 保留每一级原因（供「去设置」引导）', async () => {
        const res = await runLocateChain([
            { source: 'wx-jssdk', probe: () => Promise.reject({ errMsg: 'getLocation:fail auth deny' }) },
            { source: 'uni', probe: () => null },
        ], { timeoutMs: 200, budgetMs: 1000 });
        expect(res.point).toBeNull();
        expect(res.attempts).toEqual([
            { source: 'wx-jssdk', ok: false, reason: 'denied' },
            { source: 'uni', ok: false, reason: 'empty' },
        ]);
    });

    it('近似点带 approximate 标记（UI 据此提示骑手核对）', async () => {
        const res = await runLocateChain([{ source: 'fallback', probe: () => ({ lat: 30, lng: 120 }), approximate: true }]);
        expect(res.point).toMatchObject({ source: 'fallback', approximate: true });
    });
});

describe('classifyLocateError', () => {
    it('授权拒绝归为 denied，超时归为 timeout，其余 error', () => {
        expect(classifyLocateError({ errMsg: 'getLocation:fail auth deny' })).toBe('denied');
        expect(classifyLocateError({ errMsg: 'getLocation:fail permission denied' })).toBe('denied');
        expect(classifyLocateError(new Error('locate timeout'))).toBe('timeout');
        expect(classifyLocateError(new Error('boom'))).toBe('error');
    });
});

describe('readNavCache（Node 无 uni 存储时安全返回 null）', () => {
    it('无存储 API 不抛错', () => {
        expect(readNavCache()).toBeNull();
    });
});

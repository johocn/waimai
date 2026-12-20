import { describe, expect, it } from 'vitest';
import {
    buildAmapUri,
    buildBaiduUri,
    buildTencentUri,
    detectH5Env,
    executeNavPlan,
    navCopyText,
    normalizePhone,
    planCall,
    planFullNav,
    planNav,
    resolveFullNavPoints,
    toPoint,
} from '../src/pkg-rider/nav-phone';

const labels = { store: '取货店铺', handover: '交接点', building: '收货楼栋' };
const store = { lat: 30, lng: 120, name: '一食堂', address: '一食堂 1 楼' };
const building = { lat: 30.01, lng: 120.01, name: '3 号楼', address: '东区 3 号楼' };
const handover = { lat: 30.005, lng: 120.005, name: '东门交接点', address: '东门' };

/** 遍历 7 种宿主环境，断言导航/全程导航/拨号都有可用计划（不遗漏任何端） */
const ENVS = ['app', 'mp-weixin', 'mp-alipay', 'mp-toutiao', 'h5-wechat', 'h5-mobile', 'h5-desktop'] as const;

describe('toPoint（坐标兜底）', () => {
    it('缺失 / 空串 / 非数字 / (0,0) 一律视为无坐标', () => {
        expect(toPoint(null)).toBeNull();
        expect(toPoint({ lat: null, lng: 120 })).toBeNull();
        expect(toPoint({ lat: '', lng: '' })).toBeNull();
        expect(toPoint({ lat: 'abc', lng: 120 })).toBeNull();
        expect(toPoint({ lat: 0, lng: 0 })).toBeNull();
    });

    it('合法坐标 trim 名称与地址', () => {
        expect(toPoint({ lat: '30.5', lng: 120.5, name: ' 3 号楼 ', address: ' 东区 ' }))
            .toEqual({ lat: 30.5, lng: 120.5, name: '3 号楼', address: '东区' });
    });
});

describe('detectH5Env', () => {
    it('微信内置浏览器 / 手机浏览器 / 桌面浏览器', () => {
        expect(detectH5Env('Mozilla/5.0 (iPhone) MicroMessenger/8.0')).toBe('h5-wechat');
        expect(detectH5Env('Mozilla/5.0 (Linux; Android 13) Mobile')).toBe('h5-mobile');
        expect(detectH5Env('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('h5-desktop');
        expect(detectH5Env(null)).toBe('h5-desktop');
    });
});

describe('单点导航计划（7 端矩阵）', () => {
    it('每个端都有首选动作，且必带复制地址兜底', () => {
        for (const env of ENVS) {
            const plan = planNav(env, building, { key: 'KEY' })!;
            expect(plan).toBeTruthy();
            expect(plan.primary).toBeTruthy();
            const kinds = plan.fallbacks.map(f => f.kind);
            if (env === 'h5-desktop') {
                expect(plan.primary.kind).toBe('copy');
            } else {
                expect(kinds).toContain('copy');
            }
        }
    });

    it('微信小程序走内置地图（wx.openLocation），并降级 uni.openLocation', () => {
        const plan = planNav('mp-weixin', building)!;
        expect(plan.primary).toMatchObject({ kind: 'wx-open-location', point: building });
        expect(plan.fallbacks[0].kind).toBe('open-location');
    });

    it('App 用 uni.openLocation，配 Key 时外部地图排在前面', () => {
        const withKey = planNav('app', building, { key: 'KEY' })!;
        expect(withKey.primary.kind).toBe('open-location');
        expect(withKey.fallbacks[0]).toMatchObject({ kind: 'tencent-uri' });
        const noKey = planNav('app', building)!;
        expect(noKey.fallbacks[0].kind).toBe('amap-uri');
    });

    it('支付宝 / 抖音小程序只有内置地图，失败后复制', () => {
        for (const env of ['mp-alipay', 'mp-toutiao'] as const) {
            const plan = planNav(env, building)!;
            expect(plan.primary.kind).toBe('open-location');
            expect(plan.fallbacks.map(f => f.kind)).toEqual(['copy']);
        }
    });

    it('微信内置浏览器：有 Key 用腾讯 URI，无 Key 落到高德', () => {
        const withKey = planNav('h5-wechat', building, { key: 'KEY' })!;
        expect(withKey.primary).toMatchObject({ kind: 'tencent-uri' });
        expect((withKey.primary as any).url).toContain('referer=KEY');
        const noKey = planNav('h5-wechat', building)!;
        expect(noKey.primary.kind).toBe('amap-uri');
    });

    it('手机浏览器：高德优先，百度与腾讯逐级降级', () => {
        const plan = planNav('h5-mobile', building, { key: 'KEY' })!;
        expect(plan.primary.kind).toBe('amap-uri');
        expect(plan.fallbacks.map(f => f.kind)).toEqual(['tencent-uri', 'baidu-uri', 'copy']);
    });

    it('桌面浏览器直接复制（无地图 App、无拨号能力）', () => {
        const plan = planNav('h5-desktop', building)!;
        expect(plan.primary).toMatchObject({ kind: 'copy' });
        expect((plan.primary as any).text).toContain('30.01,120.01');
    });

    it('无坐标返回 null（调用方提示联系顾客）', () => {
        expect(planNav('h5-mobile', null)).toBeNull();
    });
});

describe('外部地图 URI 编码', () => {
    it('腾讯 URI：中文名编码 + 骑行 + tocoord', () => {
        const url = buildTencentUri(building, 'K EY');
        expect(url).toContain(`to=${encodeURIComponent('3 号楼')}`);
        expect(url).toContain('tocoord=30.01,120.01');
        expect(url).toContain('referer=K%20EY');
        expect(buildTencentUri(building, '')).toBe('');
    });

    it('高德 URI：lng,lat 顺序 + callnative=0 + 途经点', () => {
        const url = buildAmapUri(building, store);
        expect(url).toContain('to=120.01,30.01,');
        expect(url).toContain('callnative=0');
        expect(url).toContain(`via=120,30,${encodeURIComponent('一食堂')}`);
        expect(url).toContain('mode=ride');
    });

    it('百度 URI：gcj02 + 编码目的地', () => {
        const url = buildBaiduUri(building);
        expect(url).toContain('coord_type=gcj02');
        expect(url).toContain(encodeURIComponent('latlng:30.01,120.01|name:3 号楼'));
        expect(buildBaiduUri(null)).toBe('');
    });

    it('复制文案包含名称、地址、坐标与途经点', () => {
        const text = navCopyText(building, store);
        expect(text).toContain('先到：一食堂 一食堂 1 楼');
        expect(text).toContain('3 号楼');
        expect(text).toContain('30.01,120.01');
        expect(navCopyText(null)).toBe('');
    });
});

describe('全程导航（取货 → 送达）', () => {
    const r3 = {
        fulfillmentRoute: 'R3',
        deliveryStatus: 'assigned',
        storeLat: 30,
        storeLng: 120,
        storeName: '一食堂',
        buildingLat: 30.01,
        buildingLng: 120.01,
        buildingName: '3 号楼',
    };

    it('未取货：取货点作为唯一途经点', () => {
        const resolved = resolveFullNavPoints(r3, labels)!;
        expect(resolved.target.name).toBe('3 号楼');
        expect(resolved.via?.name).toBe('一食堂');
    });

    it('已取货不再带途经点；接力第二段目标为楼栋', () => {
        expect(resolveFullNavPoints({ ...r3, deliveryStatus: 'in_progress' }, labels)!.via).toBeNull();
        const relay = resolveFullNavPoints(
            {
                ...r3,
                fulfillmentRoute: 'R1',
                handoverPointName: handover.name,
                handoverPointLat: handover.lat,
                handoverPointLng: handover.lng,
                handoverPointAddress: handover.address,
            },
            labels,
        )!;
        expect(relay.target.name).toBe('东门交接点');
    });

    it('缺目标坐标返回 null（调用方提示逐段导航）', () => {
        expect(resolveFullNavPoints({ ...r3, buildingLat: null }, labels)).toBeNull();
    });

    it('H5 手机端：高德全程（带 via），腾讯为降级', () => {
        const plan = planFullNav('h5-mobile', r3, labels, 'KEY')!;
        expect(plan.primary.kind).toBe('amap-uri');
        expect((plan.primary as any).url).toContain('via=120,30,');
        expect(plan.fallbacks[0].kind).toBe('tencent-uri');
    });

    it('微信内置浏览器：腾讯全程优先（含 via），无 Key 落到高德', () => {
        const withKey = planFullNav('h5-wechat', r3, labels, 'KEY')!;
        expect((withKey.primary as any).url).toContain('viacoord=30,120');
        expect(planFullNav('h5-wechat', r3, labels, '')!.primary.kind).toBe('amap-uri');
    });

    it('桌面直接复制；小程序/App 只导终点并保留复制兜底', () => {
        expect(planFullNav('h5-desktop', r3, labels)!.primary.kind).toBe('copy');
        const mini = planFullNav('mp-weixin', r3, labels)!;
        expect(mini.primary.kind).toBe('wx-open-location');
        expect(mini.fallbacks.some(f => f.kind === 'copy')).toBe(true);
        expect(planFullNav('app', r3, labels)!.primary.kind).toBe('open-location');
    });
});

describe('normalizePhone（号码清洗）', () => {
    it('去空格/横线/括号，保留国际区号 +', () => {
        expect(normalizePhone('+86 138-0000 0000')).toBe('+8613800000000');
        expect(normalizePhone('(010) 8888 6666')).toBe('01088886666');
        expect(normalizePhone('虚拟号 1010,8888')).toBe('10108888');
        expect(normalizePhone('  ')).toBe('');
        expect(normalizePhone(null)).toBe('');
    });
});

describe('拨号计划（7 端矩阵）', () => {
    it('桌面：不支持拨号，只给复制', () => {
        const plan = planCall('h5-desktop', '13800000000')!;
        expect(plan.actions.map(a => a.kind)).toEqual(['unsupported', 'copy']);
        expect(plan.phone).toBe('13800000000');
    });

    it('H5 手机端/微信内置浏览器：拨打 + 短信 + 复制', () => {
        for (const env of ['h5-mobile', 'h5-wechat'] as const) {
            expect(planCall(env, '13800000000')!.actions.map(a => a.kind)).toEqual(['call', 'sms', 'copy']);
        }
    });

    it('小程序与 App：拨打 + 复制（无短信 API）', () => {
        for (const env of ['app', 'mp-weixin', 'mp-alipay', 'mp-toutiao'] as const) {
            expect(planCall(env, '13800000000')!.actions.map(a => a.kind)).toEqual(['call', 'copy']);
        }
    });

    it('虚拟号/脱敏号为空时不给拨打动作，避免点了没反应', () => {
        expect(planCall('mp-weixin', '')!.actions).toEqual([]);
        expect(planCall('h5-mobile', null)!.actions).toEqual([]);
    });
});

describe('执行层降级（Node 环境无平台 API 时不抛错）', () => {
    it('空计划返回 false', async () => {
        await expect(executeNavPlan(null)).resolves.toBe(false);
    });

    it('无 uni/wx/window 时逐级降级后返回 false', async () => {
        const plan = planNav('mp-weixin', building)!;
        await expect(executeNavPlan(plan)).resolves.toBe(false);
    });
});

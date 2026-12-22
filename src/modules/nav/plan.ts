/**
 * 导航模块 · 导航计划（纯函数，可单测）。
 *
 * 只产出「首选动作 + 逐级降级」，不触碰任何平台 API；执行在 exec.ts。
 * 页面不再直接写 window.location.href / uni.openLocation，避免某一端静默失败。
 *
 * 起点约定：单点导航必须显式传 origin（骑手当前定位）。H5 地图 URI 不带起点时
 * 依赖设备自身定位，而骑手端最常见的问题就是「微信里定位失败 → 打开地图后起点空/跑偏」，
 * 所以 origin 作为必填参数强制调用方上报；确实取不到时传 null，由地图 App 自行定位。
 */

import { toPoint, type NavPoint } from './coords';
import type { NavEnv } from './env';

export type { NavPoint } from './coords';

export interface NavLabels {
    store: string;
    handover: string;
    building: string;
}

export type NavAction =
    | { kind: 'tencent-uri'; url: string }
    | { kind: 'amap-uri'; url: string }
    | { kind: 'baidu-uri'; url: string }
    | { kind: 'open-location'; point: NavPoint }
    | { kind: 'wx-open-location'; point: NavPoint }
    | { kind: 'copy'; text: string };

export interface NavPlan {
    primary: NavAction;
    fallbacks: NavAction[];
}

export interface NavPlanOptions {
    /** 腾讯地图 Key：有 Key 才能在微信内用腾讯 URI */
    key?: string | null;
    /** 骑手当前定位：必须显式传入（取不到传 null） */
    origin: NavPoint | null;
}

const enc = encodeURIComponent;

/** 腾讯地图 URI：有 Key 才能用（H5/微信内置浏览器最稳的骑行导航入口） */
export function buildTencentUri(
    point: NavPoint | null,
    key: string | null | undefined,
    origin?: NavPoint | null,
): string {
    if (!point || !String(key ?? '').trim()) return '';
    let url = `https://apis.map.qq.com/uri/v1/routeplan?type=ride&to=${enc(point.name)}`
        + `&tocoord=${point.lat},${point.lng}&referer=${enc(String(key).trim())}`;
    if (origin) url += `&from=${enc(origin.name)}&fromcoord=${origin.lat},${origin.lng}`;
    return url;
}

/** 高德 URI（Web 端 universal link，不依赖 callnative，未装高德也能落到网页版） */
export function buildAmapUri(point: NavPoint | null, via?: NavPoint | null, origin?: NavPoint | null): string {
    if (!point) return '';
    let url = `https://uri.amap.com/navigation?to=${point.lng},${point.lat},${enc(point.name)}`
        + '&mode=ride&callnative=0&src=waimai-rider';
    // 起点显式传入（H5 定位兜底）：不传时高德按设备定位自行取起点
    if (origin) url += `&from=${origin.lng},${origin.lat},${enc(origin.name)}`;
    if (via) url += `&via=${via.lng},${via.lat},${enc(via.name)}`;
    return url;
}

/** 百度 URI（coord_type=gcj02 与后端坐标同源，避免偏移） */
export function buildBaiduUri(point: NavPoint | null): string {
    if (!point) return '';
    const dest = enc(`latlng:${point.lat},${point.lng}|name:${point.name}`);
    return `https://api.map.baidu.com/direction?destination=${dest}&mode=riding&coord_type=gcj02&src=waimai-rider`;
}

/** 复制导航文案：名称 + 地址 + 坐标（黏贴到任意地图 App 都能定位） */
export function navCopyText(point: NavPoint | null, via?: NavPoint | null, origin?: NavPoint | null): string {
    if (!point) return '';
    const lines = [point.name, point.address, `${point.lat},${point.lng}`].filter(Boolean);
    if (via) lines.unshift(`先到：${[via.name, via.address].filter(Boolean).join(' ')}`);
    if (origin) lines.unshift(`从：${[origin.name, `${origin.lat},${origin.lng}`].filter(Boolean).join(' ')}`);
    return lines.join('\n');
}

/** 单点导航计划：小程序走平台内置地图，H5 走 URI（微信内优先腾讯），桌面直接复制 */
export function planNav(env: NavEnv, point: NavPoint | null, opts: NavPlanOptions): NavPlan | null {
    if (!point) return null;
    const origin = opts?.origin ?? null;
    const copy: NavAction = { kind: 'copy', text: navCopyText(point, null, origin) };
    const tencent = buildTencentUri(point, opts?.key, origin);
    const amap: NavAction = { kind: 'amap-uri', url: buildAmapUri(point, null, origin) };
    const baidu: NavAction = { kind: 'baidu-uri', url: buildBaiduUri(point) };
    switch (env) {
        case 'mp-weixin':
            // 微信小程序只能用 wx.openLocation（内置地图，底部可跳转导航 App）
            return {
                primary: { kind: 'wx-open-location', point },
                fallbacks: [{ kind: 'open-location', point }, copy],
            };
        case 'app':
            return {
                primary: { kind: 'open-location', point },
                fallbacks: [...(tencent ? [{ kind: 'tencent-uri' as const, url: tencent }] : []), amap, copy],
            };
        case 'mp-alipay':
        case 'mp-toutiao':
            return { primary: { kind: 'open-location', point }, fallbacks: [copy] };
        case 'h5-wechat':
            return tencent
                ? { primary: { kind: 'tencent-uri', url: tencent }, fallbacks: [amap, copy] }
                : { primary: amap, fallbacks: [copy] };
        case 'h5-mobile':
            return {
                primary: amap,
                fallbacks: [...(tencent ? [{ kind: 'tencent-uri' as const, url: tencent }] : []), baidu, copy],
            };
        case 'h5-desktop':
        default:
            // 桌面没有地图 App：直接复制地址，由骑手在手机端处理
            return { primary: copy, fallbacks: [] };
    }
}

/**
 * 腾讯「全程导航」URI：未取货把取货点作为途经点（先取后送），与 planFullNav 同口径。
 * origin 为骑手起点：H5 只能靠定位兜底取到，有则显式带上，避免地图 App 起点不准导致绕路。
 */
export function buildQqFullNavUrl(
    nav: any,
    key: string,
    labels: NavLabels,
    origin?: NavPoint | null,
): string {
    if (!key) return '';
    const relay = ['R1', 'R2'].includes(String(nav?.fulfillmentRoute ?? ''));
    const secondLeg = nav?.leg != null ? Number(nav.leg) === 2 : !!nav?.isSecondLeg;
    const picked = String(nav?.deliveryStatus ?? '') === 'in_progress';
    const store = toPoint({ lat: nav?.storeLat, lng: nav?.storeLng, name: nav?.storeName || labels.store });
    const handover = toPoint({
        lat: nav?.handoverPointLat,
        lng: nav?.handoverPointLng,
        name: nav?.handoverPointName || labels.handover,
    });
    // 第一段送达交接点、第二段送达楼栋；未取货时把取货点作为途经点（先取后送）
    const building = toPoint({ lat: nav?.buildingLat, lng: nav?.buildingLng, name: nav?.buildingName || labels.building });
    const target = relay && !secondLeg ? handover : building;
    const via = picked ? null : secondLeg ? handover : store;
    if (!target) return '';
    let url = `https://apis.map.qq.com/uri/v1/routeplan?type=ride&to=${enc(target.name)}&tocoord=${target.lat},${target.lng}&referer=${enc(key)}`;
    if (origin) url += `&from=${enc(origin.name)}&fromcoord=${origin.lat},${origin.lng}`;
    if (via) url += `&via=${enc(via.name)}&viacoord=${via.lat},${via.lng}`;
    return url;
}

/** 全程导航点位解析：未取货把取货点作为途经点（先取后送） */
export function resolveFullNavPoints(nav: any, labels: NavLabels): { target: NavPoint; via: NavPoint | null } | null {
    if (!nav) return null;
    const relay = ['R1', 'R2'].includes(String(nav.fulfillmentRoute ?? ''));
    const secondLeg = nav.leg != null ? Number(nav.leg) === 2 : !!nav.isSecondLeg;
    const picked = String(nav.deliveryStatus ?? '') === 'in_progress';
    const store = toPoint({ lat: nav.storeLat, lng: nav.storeLng, name: nav.storeName || labels.store, address: nav.storeAddress });
    const handover = toPoint({
        lat: nav.handoverPointLat,
        lng: nav.handoverPointLng,
        name: nav.handoverPointName || labels.handover,
        address: nav.handoverPointAddress,
    });
    const building = toPoint({
        lat: nav.buildingLat,
        lng: nav.buildingLng,
        name: nav.buildingName || labels.building,
        address: nav.buildingDetail,
    });
    const target = relay && !secondLeg ? handover : building;
    const via = picked ? null : secondLeg ? handover : store;
    return target ? { target, via } : null;
}

/**
 * 导航起点兜底锚点（设备定位失败时使用，近似起点）：
 * - 接力第二段（已交接，从交接点取货/出发）：交接点优先，其次店铺；
 * - 接力第一段：店铺优先，其次交接点；
 * - 直达单（R3/R5 等）：只用店铺，避免误把接力交接点当起点。
 */
export function resolveNavAnchor(nav: any, labels: NavLabels): NavPoint | null {
    if (!nav) return null;
    const relay = ['R1', 'R2'].includes(String(nav.fulfillmentRoute ?? ''));
    const secondLeg = nav.leg != null ? Number(nav.leg) === 2 : !!nav.isSecondLeg;
    const store = toPoint({
        lat: nav.storeLat,
        lng: nav.storeLng,
        name: nav.storeName || labels.store,
        address: nav.storeAddress,
    });
    const handover = toPoint({
        lat: nav.handoverPointLat,
        lng: nav.handoverPointLng,
        name: nav.handoverPointName || labels.handover,
        address: nav.handoverPointAddress,
    });
    if (secondLeg) return handover ?? store;
    if (relay) return store ?? handover;
    return store;
}

/**
 * 全程导航计划：
 * - H5（微信内 / 手机浏览器）支持途经点，一次规划「取货 → 送达」；
 * - 小程序与 App 一次只能导一个终点，先导到达标点，取货点写入复制文案与提示；
 * - 桌面无地图 App，直接复制。
 */
export function planFullNav(
    env: NavEnv,
    nav: any,
    labels: NavLabels,
    opts: NavPlanOptions,
): NavPlan | null {
    const resolved = resolveFullNavPoints(nav, labels);
    if (!resolved) return null;
    const { target, via } = resolved;
    const from = opts?.origin ?? null;
    const copy: NavAction = { kind: 'copy', text: navCopyText(target, via, from) };
    const tencent = buildQqFullNavUrl(nav, String(opts?.key ?? '').trim(), labels, from);
    const amapUrl = buildAmapUri(target, via, from);
    if (env === 'h5-wechat' || env === 'h5-mobile') {
        if (env === 'h5-wechat' && tencent) {
            return {
                primary: { kind: 'tencent-uri', url: tencent },
                fallbacks: [{ kind: 'amap-uri', url: amapUrl }, copy],
            };
        }
        return {
            primary: { kind: 'amap-uri', url: amapUrl },
            fallbacks: [...(tencent ? [{ kind: 'tencent-uri' as const, url: tencent }] : []), copy],
        };
    }
    if (env === 'h5-desktop') return { primary: copy, fallbacks: [] };
    // 小程序 / App：终点由单点计划决定，复制文案里保留途经点
    const single = planNav(env, target, { key: opts?.key, origin: from });
    if (!single) return null;
    return { primary: single.primary, fallbacks: [...single.fallbacks, copy] };
}

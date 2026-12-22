/**
 * 导航模块 · 坐标工具（无平台 API，可单测）。
 *
 * 全链路统一 gcj02（后端 customFields、腾讯/高德/百度 URI 同源）：
 * - 浏览器 navigator.geolocation 给的是 wgs84，必须纠偏后再用，否则路线会偏 100~700m；
 * - 缺失坐标（null/空串/非数字/(0,0)）一律视为无效，避免把骑手导到几内亚湾。
 */

export interface GeoPoint {
    lat: number;
    lng: number;
    /** 定位精度（米）：浏览器/IP 定位才有 */
    accuracy?: number;
}

export interface NavPoint {
    lat: number;
    lng: number;
    name: string;
    address?: string;
}

/** 经纬度是否可用：有限数、在合法范围、且不是 (0,0) */
export function isValidLatLng(lat: unknown, lng: unknown): boolean {
    const a = lat == null || lat === '' ? NaN : Number(lat);
    const b = lng == null || lng === '' ? NaN : Number(lng);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    if (Math.abs(a) > 90 || Math.abs(b) > 180) return false;
    return !(a === 0 && b === 0);
}

/** 任意入参 → GeoPoint；缺失/非法返回 null（Number(null)===0 会把缺失误判成 (0,0)，必须先判空） */
export function toGeoPoint(input: { lat?: any; lng?: any; accuracy?: any } | null | undefined): GeoPoint | null {
    if (!input) return null;
    if (!isValidLatLng(input.lat, input.lng)) return null;
    const point: GeoPoint = { lat: Number(input.lat), lng: Number(input.lng) };
    const accuracy = Number(input.accuracy);
    if (Number.isFinite(accuracy) && accuracy > 0) point.accuracy = accuracy;
    return point;
}

/** 任意入参 → 导航点；名称/地址 trim，缺失转空串 */
export function toPoint(input: {
    lat?: any;
    lng?: any;
    name?: string | null;
    address?: string | null;
} | null | undefined): NavPoint | null {
    const geo = toGeoPoint(input);
    if (!geo) return null;
    return {
        lat: geo.lat,
        lng: geo.lng,
        name: String(input?.name ?? '').trim(),
        address: String(input?.address ?? '').trim(),
    };
}

/** 中国大陆范围粗判：境外坐标 wgs84≈gcj02，不能套用偏移算法 */
export function isOutOfChina(lat: number, lng: number): boolean {
    return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

const A = 6378245.0;
const EE = 0.00669342162296594323;
const PI = Math.PI;

function transformLat(x: number, y: number): number {
    let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
    ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
    ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
    return ret;
}

function transformLng(x: number, y: number): number {
    let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
    ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
    ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
    return ret;
}

/** WGS84 → GCJ02：非法坐标原样返回；境外不纠偏（避免把境外点整体平移） */
export function wgs84ToGcj02(point: GeoPoint): GeoPoint {
    if (!isValidLatLng(point.lat, point.lng)) return point;
    if (isOutOfChina(point.lat, point.lng)) return point;
    const dLat = transformLat(point.lng - 105.0, point.lat - 35.0);
    const dLng = transformLng(point.lng - 105.0, point.lat - 35.0);
    const radLat = (point.lat / 180.0) * PI;
    let magic = Math.sin(radLat);
    magic = 1 - EE * magic * magic;
    const sqrtMagic = Math.sqrt(magic);
    const lat = point.lat + (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
    const lng = point.lng + (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
    return point.accuracy != null ? { lat, lng, accuracy: point.accuracy } : { lat, lng };
}

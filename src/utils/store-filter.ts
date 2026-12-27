import { getStoreStatus } from './store-status';

export interface StoreLike {
    name: string;
    tags: string[];
    channelId?: string | number;
    paused?: boolean;
    /** 今日休业（§70 营业日历）：视为打烊 */
    closedToday?: boolean;
    businessHours?: string | null;
    deliveryMinutes?: number | null;
    minOrderAmount?: number | null;
    deliveryFee?: number | null;
    promoText?: string;
    /** 结构化满减规则（优先于 promoText 文本解析） */
    promoRules?: Array<{ thresholdFen: number; discountFen: number }>;
    /** 当前定位到门店的直线距离（米）；null=门店未配置坐标或定位不可用 */
    distanceM?: number | null;
    /** 店铺评分（1 位小数，无评价为 null） */
    rating?: number | null;
    /** 月售 */
    monthlySales?: number | null;
}

export type StoreSort = 'default' | 'distance' | 'fastest' | 'minOrder' | 'freeDelivery';

export interface StoreFilterOptions {
    /** 仅营业中 */
    openOnly?: boolean;
    /** 免配送费（deliveryFee === 0；null 视为未配置，不算免费） */
    freeDelivery?: boolean;
    /** 起送价上限（元） */
    minOrderMax?: number | null;
    /** 有优惠（promoText 非空或配置了结构化满减规则） */
    hasPromo?: boolean;
}

/** spec §12.2：搜索（店名包含、不分大小写）优先于分类 pills；未配置 tag 的店铺归入「全部」 */
export function filterStores(list: StoreLike[], keyword: string, tag: string): StoreLike[] {
    let out = list;
    const kw = keyword.trim().toLowerCase();
    if (kw) {
        out = out.filter(s => s.name.toLowerCase().includes(kw));
        return out;
    }
    if (tag && tag !== '全部') {
        out = out.filter(s => s.tags.includes(tag));
    }
    return out;
}

export function applyStoreFilters(list: StoreLike[], opts: StoreFilterOptions = {}): StoreLike[] {
    let out = list;
    if (opts.openOnly) {
        out = out.filter(s => !s.paused && !s.closedToday
            && getStoreStatus(s.businessHours).state !== 'closed');
    }
    if (opts.freeDelivery) out = out.filter(s => Number(s.deliveryFee) === 0);
    if (opts.hasPromo) out = out.filter(s => hasStorePromo(s));
    if (opts.minOrderMax != null) {
        const cap = opts.minOrderMax * 100;
        out = out.filter(s => s.minOrderAmount != null && s.minOrderAmount <= cap);
    }
    return out;
}

/** 排序：收藏店恒置前（default 也生效）；空值（未配置）排最后 */
export function sortStores(list: StoreLike[], sort: StoreSort, favoriteIds: string[] = []): StoreLike[] {
    const favSet = new Set((favoriteIds ?? []).map(String));
    const favFirst = (a: StoreLike, b: StoreLike) =>
        Number(favSet.has(String(b.channelId))) - Number(favSet.has(String(a.channelId)));
    const out = [...list];
    if (sort === 'distance') {
        return out.sort((a, b) => favFirst(a, b) || (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
    }
    if (sort === 'fastest') {
        return out.sort((a, b) => favFirst(a, b) || (a.deliveryMinutes ?? Infinity) - (b.deliveryMinutes ?? Infinity));
    }
    if (sort === 'minOrder') {
        return out.sort((a, b) => favFirst(a, b) || (a.minOrderAmount ?? Infinity) - (b.minOrderAmount ?? Infinity));
    }
    if (sort === 'freeDelivery') {
        return out.sort((a, b) => favFirst(a, b) || (a.deliveryFee ?? Infinity) - (b.deliveryFee ?? Infinity));
    }
    // 综合排序：评分 > 销量 > 时效 > 距离 > 优惠；休息/今日休业沉底
    return out.sort((a, b) => favFirst(a, b) || comprehensiveScore(b) - comprehensiveScore(a));
}

/** 综合排序打分（越高越靠前） */
export function comprehensiveScore(s: StoreLike): number {
    let score = 0;
    if (s.rating != null && Number.isFinite(Number(s.rating))) {
        score += Math.max(0, Math.min(5, Number(s.rating))) * 12;
    }
    const sales = Number(s.monthlySales) || 0;
    if (sales > 0) score += Math.log10(sales + 1) * 8;
    if (s.deliveryMinutes != null && Number.isFinite(Number(s.deliveryMinutes))) {
        score += Math.max(0, 60 - Math.min(60, Number(s.deliveryMinutes))) * 0.3;
    }
    if (s.distanceM != null && Number.isFinite(Number(s.distanceM))) {
        score -= Math.min(10, Number(s.distanceM) / 1000) * 1.5;
    }
    if (Number(s.deliveryFee) === 0) score += 4;
    if (hasStorePromo(s)) score += 3;
    if (s.paused || s.closedToday) score -= 100;
    return score;
}

/** 是否有满减优惠：promoText 非空或配置了结构化满减规则 */
export function hasStorePromo(s: Pick<StoreLike, 'promoText' | 'promoRules'>): boolean {
    return !!String(s.promoText ?? '').trim() || (Array.isArray(s.promoRules) && s.promoRules.length > 0);
}

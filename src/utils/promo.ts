/** 满减活动解析：优先结构化规则（后端 promoRules），未配置时回落 promoText 自由文本（如「满30减5」） */

export interface PromoRule {
    thresholdFen: number;
    discountFen: number;
}

export type PromoRuleInput = Array<{ thresholdFen?: number | string; discountFen?: number | string }> | null | undefined;

export interface PromoHint {
    thresholdFen: number;
    discountFen: number;
    gapFen: number;
    reached: boolean;
}

const RULE_RE = /满\s*(\d+(?:\.\d+)?)\s*元?\s*减\s*(\d+(?:\.\d+)?)\s*元?/g;

function toFen(yuan: string): number {
    return Math.round(Number(yuan) * 100);
}

/** 解析出全部满减档位（按门槛升序）；无匹配返回空数组 */
export function parsePromoRules(text?: string | null): PromoRule[] {
    if (!text) return [];
    const rules: PromoRule[] = [];
    const seen = new Set<number>();
    RULE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = RULE_RE.exec(text))) {
        const thresholdFen = toFen(m[1]);
        const discountFen = toFen(m[2]);
        if (!Number.isFinite(thresholdFen) || !Number.isFinite(discountFen) || thresholdFen <= 0 || discountFen <= 0) continue;
        if (seen.has(thresholdFen)) continue;
        seen.add(thresholdFen);
        rules.push({ thresholdFen, discountFen });
    }
    return rules.sort((a, b) => a.thresholdFen - b.thresholdFen);
}

/** 结构化规则宽松解析：脏项丢弃、门槛去重、按门槛升序（永不抛错） */
export function parsePromoRulesStructured(rules?: PromoRuleInput): PromoRule[] {
    if (!Array.isArray(rules)) return [];
    const out: PromoRule[] = [];
    const seen = new Set<number>();
    for (const item of rules) {
        if (!item || typeof item !== 'object') continue;
        const thresholdFen = Math.round(Number(item.thresholdFen));
        const discountFen = Math.round(Number(item.discountFen));
        if (!Number.isFinite(thresholdFen) || !Number.isFinite(discountFen)) continue;
        if (thresholdFen <= 0 || discountFen <= 0 || discountFen >= thresholdFen) continue;
        if (seen.has(thresholdFen)) continue;
        seen.add(thresholdFen);
        out.push({ thresholdFen, discountFen });
    }
    return out.sort((a, b) => a.thresholdFen - b.thresholdFen);
}

/** 生效规则：结构化规则非空优先，否则回落 promoText 文本解析 */
export function resolvePromoRules(rules: PromoRuleInput, text?: string | null): PromoRule[] {
    const structured = parsePromoRulesStructured(rules);
    return structured.length ? structured : parsePromoRules(text);
}

/** 结构化规则 → 展示文案：满20减4 满30减8 */
export function formatPromoRules(rules?: PromoRuleInput): string {
    return parsePromoRulesStructured(rules)
        .map(r => `满${yuan(r.thresholdFen)}减${yuan(r.discountFen)}`)
        .join(' ');
}

/** 生效满减文案：promoText 非空优先，空则用结构化规则生成 */
export function effectivePromoText(text?: string | null, rules?: PromoRuleInput): string {
    const t = String(text ?? '').trim();
    return t || formatPromoRules(rules);
}

/**
 * 凑单提示：
 * - 已过门槛 → reached=true，返回已达成的最高门槛优惠
 * - 未过门槛 → 返回最近一档，gapFen 为还差金额
 * - 无规则 → null
 */
export function nextPromoHint(text: string | null | undefined, goodsFen: number, structuredRules?: PromoRuleInput): PromoHint | null {
    const rules = resolvePromoRules(structuredRules, text);
    if (!rules.length) return null;
    const amount = Number.isFinite(goodsFen) ? Math.max(0, goodsFen) : 0;
    const reached = rules.filter(r => amount >= r.thresholdFen).pop();
    if (reached) {
        return { ...reached, gapFen: 0, reached: true };
    }
    const next = rules.find(r => amount < r.thresholdFen)!;
    return { ...next, gapFen: next.thresholdFen - amount, reached: false };
}

/** 金额（分）→ 元字符串，整数不带小数 */
export function yuan(fen: number): string {
    const v = Math.max(0, Math.round(fen)) / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

export interface PromoTier extends PromoRule {
    /** 当前商品金额已过该档门槛 */
    reached: boolean;
    /** 是否为下一档（未达成中门槛最低的一档） */
    next: boolean;
    /** 距该档门槛差额（已达成或非下一档为 0） */
    gapFen: number;
}

/**
 * 阶梯满减面板：返回全部档位及达成状态，供店铺/购物车展示「满X减Y」进度。
 * 无规则返回空数组；金额缺失按 0 处理。
 */
export function promoTiers(text: string | null | undefined, amountFen: number, structuredRules?: PromoRuleInput): PromoTier[] {
    const rules = resolvePromoRules(structuredRules, text);
    if (!rules.length) return [];
    const amount = Number.isFinite(amountFen) ? Math.max(0, amountFen) : 0;
    const nextRule = rules.find(r => amount < r.thresholdFen);
    return rules.map(r => ({
        ...r,
        reached: amount >= r.thresholdFen,
        next: !!nextRule && nextRule.thresholdFen === r.thresholdFen,
        gapFen: nextRule && nextRule.thresholdFen === r.thresholdFen ? r.thresholdFen - amount : 0,
    }));
}

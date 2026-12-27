import { describe, expect, it } from 'vitest';
import {
    effectivePromoText,
    formatPromoRules,
    nextPromoHint,
    parsePromoRulesStructured,
    promoTiers,
    resolvePromoRules,
} from '../src/utils/promo';

describe('promo 结构化满减规则', () => {
    it('结构化规则优先于 promoText 文本解析', () => {
        const rules = resolvePromoRules(
            [{ thresholdFen: 3000, discountFen: 800 }, { thresholdFen: 2000, discountFen: 400 }],
            '满20减4',
        );
        expect(rules).toEqual([
            { thresholdFen: 2000, discountFen: 400 },
            { thresholdFen: 3000, discountFen: 800 },
        ]);
        const hint = nextPromoHint('满20减4', 2500, [{ thresholdFen: 2000, discountFen: 400 }, { thresholdFen: 3000, discountFen: 800 }]);
        expect(hint).toEqual({ thresholdFen: 2000, discountFen: 400, gapFen: 0, reached: true });
        expect(promoTiers('满20减4', 2500, [{ thresholdFen: 2000, discountFen: 400 }, { thresholdFen: 3000, discountFen: 800 }]))
            .toEqual([
                { thresholdFen: 2000, discountFen: 400, reached: true, next: false, gapFen: 0 },
                { thresholdFen: 3000, discountFen: 800, reached: false, next: true, gapFen: 500 },
            ]);
    });

    it('结构化规则为空/脏值时回落 promoText 文本解析', () => {
        expect(resolvePromoRules([], '满30减5')).toEqual([{ thresholdFen: 3000, discountFen: 500 }]);
        expect(resolvePromoRules([{ thresholdFen: 1000, discountFen: 2000 }], '满30减5'))
            .toEqual([{ thresholdFen: 3000, discountFen: 500 }]);
        expect(nextPromoHint(null, 1000, [{ thresholdFen: 2000, discountFen: 400 }]))
            .toEqual({ thresholdFen: 2000, discountFen: 400, gapFen: 1000, reached: false });
    });

    it('展示文案：promoText 优先，空则用结构化规则生成', () => {
        expect(formatPromoRules([{ thresholdFen: 2000, discountFen: 400 }, { thresholdFen: 3000, discountFen: 800 }]))
            .toBe('满20减4 满30减8');
        expect(effectivePromoText('满20减4', [{ thresholdFen: 3000, discountFen: 800 }])).toBe('满20减4');
        expect(effectivePromoText('', [{ thresholdFen: 3000, discountFen: 800 }])).toBe('满30减8');
        expect(parsePromoRulesStructured([{ thresholdFen: 3000, discountFen: 800 }, { thresholdFen: 3000, discountFen: 900 }]))
            .toEqual([{ thresholdFen: 3000, discountFen: 800 }]);
    });
});

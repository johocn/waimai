import { describe, expect, it } from 'vitest';
import { formatDistanceText, formatRatingText, formatYuanFromFen, resolveOriginalPrice, formatDiscountText } from '../src/utils/store-card';

describe('store-card helpers', () => {
    it('距离展示：米/公里与空值', () => {
        expect(formatDistanceText(0)).toBe('0m');
        expect(formatDistanceText(850)).toBe('850m');
        expect(formatDistanceText(999)).toBe('999m');
        expect(formatDistanceText(1000)).toBe('1.0km');
        expect(formatDistanceText(1250)).toBe('1.3km');
        expect(formatDistanceText(null)).toBe('');
        expect(formatDistanceText(undefined)).toBe('');
    });

    it('分转元：去掉多余小数 0', () => {
        expect(formatYuanFromFen(200)).toBe('2');
        expect(formatYuanFromFen(250)).toBe('2.5');
        expect(formatYuanFromFen(199)).toBe('1.99');
        expect(formatYuanFromFen(0)).toBe('0');
        expect(formatYuanFromFen(null)).toBe('');
    });

    it('评分文案：保留 1 位小数，无评分返回空串', () => {
        expect(formatRatingText(4.76)).toBe('4.8');
        expect(formatRatingText(5)).toBe('5.0');
        expect(formatRatingText(0)).toBe('');
        expect(formatRatingText(null)).toBe('');
    });

    it('划线价：仅高于当前售价时生效', () => {
        expect(resolveOriginalPrice(1500, 1200)).toBe(1500);
        expect(resolveOriginalPrice(1200, 1200)).toBeNull();
        expect(resolveOriginalPrice(1000, 1200)).toBeNull();
        expect(resolveOriginalPrice(null, 1200)).toBeNull();
        expect(resolveOriginalPrice(0, 1200)).toBeNull();
    });

    it('折扣文案：按售价/划线价计算并去掉多余小数 0', () => {
        expect(formatDiscountText(1500, 1200)).toBe('8折');
        expect(formatDiscountText(1000, 850)).toBe('8.5折');
        expect(formatDiscountText(1500, 1500)).toBe('');
        expect(formatDiscountText(null, 1200)).toBe('');
    });
});

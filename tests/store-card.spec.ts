import { describe, expect, it } from 'vitest';
import { formatDistanceText, formatRatingText, formatYuanFromFen } from '../src/utils/store-card';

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
});

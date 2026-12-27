import { describe, expect, it } from 'vitest';
import { hasRichTextMarkup, sanitizeRichText } from '../src/utils/rich-text';

describe('rich-text sanitize', () => {
    it('保留展示型标签与安全属性，图片补自适应样式', () => {
        const out = sanitizeRichText('<p>香辣<strong>可口</strong></p><img src="https://cdn.example.com/a.jpg" onerror="alert(1)">');
        expect(out).toContain('<p>香辣<strong>可口</strong></p>');
        expect(out).toContain('<img src="https://cdn.example.com/a.jpg" style="max-width:100%;height:auto;display:block">');
        expect(out).not.toContain('onerror');
    });

    it('去掉脚本/样式/iframe 与危险协议', () => {
        const out = sanitizeRichText(
            '<script>alert(1)</script><style>body{}</style><p onclick="x()">ok</p><a href="javascript:alert(1)">bad</a><img src="javascript:alert(1)">',
        );
        expect(out).not.toContain('script');
        expect(out).not.toContain('alert');
        expect(out).not.toContain('onclick');
        expect(out).not.toContain('javascript:');
        expect(out).toContain('<p>ok</p>');
        expect(out).toContain('bad');
    });

    it('非白名单标签去壳保留文本，纯文本原样返回', () => {
        expect(sanitizeRichText('<marquee>hello</marquee>')).toBe('hello');
        expect(sanitizeRichText('纯文本描述')).toBe('纯文本描述');
        expect(sanitizeRichText('')).toBe('');
        expect(hasRichTextMarkup('<p>x</p>')).toBe(true);
        expect(hasRichTextMarkup('纯文本')).toBe(false);
    });
});

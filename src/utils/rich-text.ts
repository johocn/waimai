/**
 * 商品富文本详情清洗：仅保留展示型标签与安全属性，去掉脚本/事件/危险协议，供 uni-app rich-text 渲染。
 * 纯函数，便于单测；解析失败/非字符串返回空串。
 */

const ALLOWED_TAGS = new Set([
    'p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
    'img', 'a', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'hr', 'sub', 'sup',
]);

const VOID_TAGS = new Set(['br', 'img', 'hr']);

const ALLOWED_ATTRS = new Set(['src', 'href', 'alt', 'title', 'width', 'height', 'colspan', 'rowspan', 'style']);

function isSafeUrl(raw: string, forImage: boolean): boolean {
    const v = raw.trim().toLowerCase();
    if (!v) return false;
    if (forImage && v.startsWith('data:image/')) return true;
    if (v.startsWith('http://') || v.startsWith('https://') || v.startsWith('//')) return true;
    // 站内相对路径（/assets/... 或 ./xxx）
    if (v.startsWith('/') || v.startsWith('./') || v.startsWith('../')) return true;
    return false;
}

function sanitizeAttrs(rawAttrs: string, tag: string): string {
    const out: string[] = [];
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(rawAttrs))) {
        const name = m[1].toLowerCase();
        const value = m[2] ?? m[3] ?? m[4] ?? '';
        if (!ALLOWED_ATTRS.has(name)) continue;
        if (name === 'src' && !isSafeUrl(value, tag === 'img')) continue;
        if (name === 'href' && !isSafeUrl(value, false)) continue;
        if (name === 'style' && /expression\s*\(|javascript:|url\s*\(/i.test(value)) continue;
        const escaped = value.replace(/"/g, '&quot;');
        out.push(`${name}="${escaped}"`);
    }
    if (tag === 'img' && !out.some(a => a.startsWith('style='))) {
        out.push('style="max-width:100%;height:auto;display:block"');
    }
    return out.length ? ' ' + out.join(' ') : '';
}

export function sanitizeRichText(html: string | null | undefined): string {
    if (typeof html !== 'string' || !html.trim()) return '';
    let s = html;
    // 去掉脚本/样式/内嵌框架/表单控件及注释
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    s = s.replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta)\b[^>]*\/?>/gi, '');
    // 逐个标签过滤：非白名单标签去壳保留文本
    s = s.replace(/<(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g, (_all, slash: string, rawTag: string, rawAttrs: string) => {
        const tag = rawTag.toLowerCase();
        if (!ALLOWED_TAGS.has(tag)) return '';
        if (slash) return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
        const attrs = sanitizeAttrs(rawAttrs || '', tag);
        if (tag === 'img' && !/\bsrc\s*=/.test(attrs)) return '';
        return `<${tag}${attrs}>`;
    });
    return s.trim();
}

/** 是否包含可展示的富文本结构（存在标签） */
export function hasRichTextMarkup(html: string | null | undefined): boolean {
    return /<\/?[a-z][^>]*>/i.test(String(html ?? ''));
}

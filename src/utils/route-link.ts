import pagesConfig from '../pages.json';

const fullPaths = new Set<string>();
const bareToFull = new Map<string, string>();

for (const p of pagesConfig.pages) {
    const full = '/' + p.path;
    fullPaths.add(full);
    bareToFull.set(full, full);
}
for (const sp of pagesConfig.subPackages || []) {
    for (const p of sp.pages) {
        const full = '/' + sp.root + '/' + p.path;
        fullPaths.add(full);
        const bare = '/' + p.path;
        // 主包同名页面优先，分包只补缺
        if (!bareToFull.has(bare)) bareToFull.set(bare, full);
    }
}

/**
 * 后台配置的站内链接容错：
 * - 缺分包前缀（如 /pages/rider-home）自动补成 /pkg-rider/pages/rider-home；
 * - 外链、已有合法完整路径、查询参数保持不变。
 */
export function normalizeAppPath(input?: string): string {
    const raw = String(input || '').trim();
    if (!raw || /^https?:\/\//i.test(raw)) return raw;
    let path = raw.replace(/^#/, '');
    if (!path.startsWith('/')) path = '/' + path;
    const q = path.indexOf('?');
    const pathname = q >= 0 ? path.slice(0, q) : path;
    const query = q >= 0 ? path.slice(q) : '';
    if (fullPaths.has(pathname)) return pathname + query;
    const mapped = bareToFull.get(pathname);
    return (mapped || pathname) + query;
}

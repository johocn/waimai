/**
 * R1 接力升级 P1 的纯函数（骑手端/用户端共用）：
 * - 第一段波次：自营池同 routeGroupId 的多单聚合成一张波次卡（P1-4）
 * - 批量取货：同渠道 + 同交接点的待取货单聚合，供一次核销（P1-3）
 * - 交接取证：争议/滞留单取货必须拍照（P1-6）
 * - 接力中判定：货已到交接点且第二段骑手未指派（P1-5）
 * 这里不依赖 uni/Vue，便于 vitest 直接覆盖。
 */

/** 接力路线（R1 商户两段 / R2 外部快递两段） */
export const RELAY_ROUTES = ['R1', 'R2'];

export function isRelayRoute(cf: any): boolean {
    return RELAY_ROUTES.includes(String(cf?.fulfillmentRoute ?? ''));
}

/** 自营波次分组结果：gid 为后端 routeGroupId，list 为组内订单 */
export function groupOwnedWaves<T extends { customFields?: any }>(tasks: T[]): Array<{ gid: string; list: T[] }> {
    const map = new Map<string, T[]>();
    for (const t of tasks ?? []) {
        const gid = t?.customFields?.routeGroupId;
        if (!gid) continue;
        const key = String(gid);
        map.set(key, [...(map.get(key) ?? []), t]);
    }
    return [...map.entries()]
        .filter(([, list]) => list.length >= 2)   // 单条不成波次，仍按普通任务展示
        .map(([gid, list]) => ({ gid, list }));
}

/** 波次内的订单 id 集合：用于把已入波次的单从「普通任务列表」剔除，避免重复展示 */
export function collectWaveOrderIds<T extends { id: any }>(waves: Array<{ list: T[] }>): Set<string> {
    return new Set(waves.flatMap(w => w.list.map(t => String(t.id))));
}

/** 批量取货分组：待取货（assigned）+ 接力单，按渠道+交接点聚合；≥2 单才需要批量入口 */
export function groupPickupOrders<T extends { customFields?: any; channelToken?: string; channelName?: string }>(
    tasks: T[],
    minCount = 2,
): Array<{ key: string; point: string; channelToken: string; channelName: string; orders: T[] }> {
    const map = new Map<string, { key: string; point: string; channelToken: string; channelName: string; orders: T[] }>();
    for (const o of tasks ?? []) {
        const cf = o?.customFields ?? {};
        if (String(cf.deliveryStatus ?? '') !== 'assigned' || !isRelayRoute(cf)) continue;
        const point = String(cf.handoverPointName ?? '').trim() || '交接点';
        const token = String(o.channelToken ?? '');
        const key = `${token}|${point}`;
        const g = map.get(key)
            ?? { key, point, channelToken: token, channelName: String(o.channelName ?? ''), orders: [] };
        g.orders.push(o);
        map.set(key, g);
    }
    return [...map.values()].filter(g => g.orders.length >= minCount);
}

/** 交接取证：滞留升级 ≥2 档或已报异常 → 取货拍照强制（与后端 rider-task.start 同口径） */
export function needsPickupPhoto(cf: any): boolean {
    return Number(cf?.relayStaleLevel ?? 0) >= 2 || !!cf?.exceptionReportedAt;
}

/** 用户端「接力中」：接力单货已到交接点、第二段骑手未指派（有骑手或终态则不算） */
export function isRelayWaiting(cf: any, hasRider: boolean, terminal: boolean): boolean {
    return !hasRider && !terminal && isRelayRoute(cf) && !!cf?.handoverAt;
}

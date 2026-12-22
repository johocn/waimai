/**
 * 导航模块 · 位置上报（页面唯一的上报入口）。
 *
 * 页面不再直接写 uni.getLocation：上报与「导航起点缓存」共用同一份定位结果，
 * 避免两处各自取点、精度与坐标系不一致（历史上就因此出现过起点为空/跑偏）。
 */

import type { GeoPoint } from './coords';
import { locateRider, writeNavCache } from './locate';
import { isH5Runtime } from './platform';

export interface LocationReporterOptions {
    /** 需要上报位置的订单（仅配送中/已接单才有意义） */
    activeTargets: () => Array<{ id: string | number }>;
    /** 逐单上报：失败由本模块吞掉，不打断轮询 */
    report: (orderId: string | number, lat: number, lng: number) => Promise<unknown>;
    /** 间隔（毫秒），默认 5000 */
    intervalMs?: number;
    /** 取到位置后的回调（页面可用来展示「已定位」等状态） */
    onPosition?: (point: GeoPoint) => void;
}

export interface LocationReporter {
    start(): void;
    stop(): void;
    /** 立即上报一次；无活动单/定位失败返回 null */
    once(): Promise<GeoPoint | null>;
}

/** 创建位置上报器：start 后按间隔循环上报，stop 幂等，重复 start 不会叠加定时器 */
export function createLocationReporter(opts: LocationReporterOptions): LocationReporter {
    const intervalMs = Math.max(1000, Number(opts.intervalMs) || 5000);
    let timer: any = null;
    let running = false;

    async function once(): Promise<GeoPoint | null> {
        if (running) return null;
        const targets = opts.activeTargets();
        // 无活动单不取点：省电，也避免骑手在接单大厅被反复弹定位授权
        if (!targets.length) return null;
        running = true;
        try {
            // 走完整定位链（不是裸 uni.getLocation）：微信内只有 JS-SDK 能稳定取点，
            // 15 秒内的缓存直接复用，兼顾轨迹密度与耗电。
            const h5 = isH5Runtime();
            const { point } = await locateRider({
                timeoutMs: h5 ? 12000 : 5000,
                budgetMs: h5 ? 13000 : 9000,
                cacheMaxAgeMs: 15_000,
            });
            if (!point) return null;
            writeNavCache(point);
            opts.onPosition?.(point);
            await Promise.all(targets.map(t =>
                opts.report(t.id, point.lat, point.lng).catch(() => undefined)));
            return point;
        } finally {
            running = false;
        }
    }

    return {
        start() {
            if (timer) return;
            void once();
            timer = setInterval(() => void once(), intervalMs);
        },
        stop() {
            if (!timer) return;
            clearInterval(timer);
            timer = null;
        },
        once,
    };
}

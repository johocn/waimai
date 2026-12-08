import { expect, type Locator, type Page } from '@playwright/test';

/** 页面内置的只读调试快照（仅 dev + __E2E__ 暴露） */
export interface TrackState {
    center: { lat: number; lng: number };
    scale: number;
    markers: number;
    polylines: number;
    track: number;
    follow: boolean;
    eta: string;
    statusKey: string;
    terminal: string;
    streamOpen: boolean;
}

export class TrackingPage {
    readonly sheet: Locator;
    readonly map: Locator;
    readonly placeholder: Locator;
    readonly eta: Locator;
    readonly followBtn: Locator;
    readonly handle: Locator;
    readonly timeline: Locator;
    readonly timelineItems: Locator;
    readonly urgeBtn: Locator;
    readonly urged: Locator;
    readonly code: Locator;

    constructor(readonly page: Page) {
        this.sheet = page.locator('.rt__sheet');
        this.map = page.locator('.rt__map');
        this.placeholder = page.locator('.rt__placeholder');
        this.eta = page.locator('.rt__eta-value');
        this.followBtn = page.locator('.rt__follow');
        this.handle = page.locator('.rt__handle');
        this.timeline = page.locator('.rt__tl');
        this.timelineItems = page.locator('.rt__tl-item');
        this.urgeBtn = page.locator('.rt__urge-btn');
        this.urged = page.locator('.rt__urged');
        this.code = page.locator('.rt__code');
    }

    /** code 即 Mock 场景（dual/dest/none/moving/...） */
    async open(code: string) {
        await this.page.goto(`#/pkg-order/pages/rider-tracking?code=${encodeURIComponent(code)}`);
        await expect(this.sheet).toBeVisible();
        await expect.poll(async () => !!(await this.state())).toBe(true);
    }

    async state(): Promise<TrackState | null> {
        return this.page.evaluate(() => (window as any).__trackState?.() ?? null);
    }

    /** 等待调试快照中的某个字段等于期望值 */
    async waitState<K extends keyof TrackState>(key: K, expected: TrackState[K], timeout = 10_000) {
        await this.page.waitForFunction(
            ([k, v]) => {
                const s = (window as any).__trackState?.();
                return !!s && JSON.stringify(s[k]) === JSON.stringify(v);
            },
            [key, expected] as const,
            { timeout },
        );
    }

    /** 统计页面发出的 SSE 建连次数（返回读取函数） */
    countStreamRequests() {
        let count = 0;
        this.page.on('request', (req) => {
            if (req.url().includes('/fulfillment/stream')) count += 1;
        });
        return () => count;
    }
}

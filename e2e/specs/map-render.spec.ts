import { expect, test } from '../fixtures/tracking';

test.describe('地图渲染', () => {
    test('双坐标：地图、骑手与楼栋同时渲染', async ({ tracking }) => {
        const streamCount = tracking.countStreamRequests();
        await tracking.open('dual');

        await expect(tracking.map).toBeVisible();
        await expect(tracking.placeholder).toHaveCount(0);
        await expect(tracking.code).toContainText('dual');

        expect((await tracking.state())?.markers).toBe(2);
        expect((await tracking.state())?.polylines).toBe(1);
        expect((await tracking.state())?.scale).toBe(16);

        // 非终态应建立 1 条 SSE
        await expect.poll(streamCount).toBe(1);
    });

    test('仅楼栋坐标：仍渲染地图，但只有 1 个 marker', async ({ tracking }) => {
        await tracking.open('dest');
        await expect(tracking.map).toBeVisible();
        await expect(tracking.placeholder).toHaveCount(0);
        expect((await tracking.state())?.markers).toBe(1);
        expect((await tracking.state())?.polylines).toBe(0);
    });

    test('无任何坐标：展示占位卡而非地图', async ({ tracking }) => {
        await tracking.open('none');
        await expect(tracking.placeholder).toBeVisible();
        await expect(tracking.map).toHaveCount(0);
        expect((await tracking.state())?.markers).toBe(0);
    });

    test('已送达：终态文案，首帧即终态不建立 SSE', async ({ tracking }) => {
        const streamCount = tracking.countStreamRequests();
        await tracking.open('delivered');

        await expect(tracking.eta).toContainText('已送达');
        expect((await tracking.state())?.terminal).toBe('Delivered');
        await expect.poll(async () => (await tracking.state())?.streamOpen).toBe(false);

        await tracking.page.waitForTimeout(1200);
        expect(streamCount()).toBe(0);
    });
});

test.describe('时间线与 ETA 渲染', () => {
    test('配送中：7 个时间线节点，当前节点高亮', async ({ tracking }) => {
        await tracking.open('dual');
        await expect(tracking.timelineItems).toHaveCount(7);
        await expect(tracking.timeline.locator('.rt__tl-item--active')).toHaveCount(1);
        await expect(tracking.timeline).toContainText('配送中');
    });

    test('ETA 与距离按投影展示', async ({ tracking }) => {
        await tracking.open('dual');
        await expect(tracking.eta).toContainText('约');
        await expect(tracking.eta).toContainText('12');
        await expect(tracking.page.locator('.rt__dist')).toContainText('800 m');
    });
});

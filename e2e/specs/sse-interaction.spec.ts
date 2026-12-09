import { expect, test } from '../fixtures/tracking';

test.describe('SSE 实时链路（Mock 分帧）', () => {
    test('非终态只建立一条 SSE 连接', async ({ tracking }) => {
        const count = tracking.countStreamRequests();
        await tracking.open('dual');
        await expect.poll(count).toBe(1);
        await tracking.page.waitForTimeout(1500);
        expect(count()).toBe(1);
    });

    test('位置持续推送时 marker/ETA/轨迹同步更新', async ({ tracking }) => {
        await tracking.open('moving');
        const first = await tracking.state();

        await expect
            .poll(async () => (await tracking.state())?.track, { timeout: 5000 })
            .toBeGreaterThan((first?.track ?? 0) + 1);

        const after = await tracking.state();
        expect(after?.eta).not.toBe(first?.eta);
        expect(after?.markers).toBe(2);
        // 轨迹折线与骑手→楼栋虚线
        expect(after?.polylines).toBe(2);
    });

    test('连接被中断后按退避自动重连并恢复数据', async ({ tracking }) => {
        const count = tracking.countStreamRequests();
        await tracking.open('reconnect');

        // 首连 → 300ms 后断开 → 1s 退避重连
        await expect.poll(count, { timeout: 8000 }).toBeGreaterThanOrEqual(2);
        await expect.poll(async () => (await tracking.state())?.track, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
        expect((await tracking.state())?.markers).toBe(2);
    });

    test('401 会话失效：显示刷新失败且不再重连', async ({ tracking }) => {
        const count = tracking.countStreamRequests();
        await tracking.open('expired');

        const updated = tracking.page.locator('.rt__updated');
        await expect(updated).toHaveClass(/rt__updated--fail/);
        await expect(updated).toContainText('失败');
        await tracking.page.waitForTimeout(1500);
        expect(count()).toBe(1);
    });

    test('收到 done 后关闭连接且不重连', async ({ tracking }) => {
        const count = tracking.countStreamRequests();
        await tracking.open('done');

        await expect.poll(async () => (await tracking.state())?.streamOpen, { timeout: 5000 }).toBe(false);
        await tracking.page.waitForTimeout(1500);
        expect(count()).toBe(1);
    });

    test('SSE 连续失败后自动降级为轮询', async ({ tracking }) => {
        let polls = 0;
        tracking.page.on('request', (req) => {
            if (req.url().includes('/shop-api') && (req.postData() || '').includes('orderFulfillment')) {
                polls += 1;
            }
        });
        await tracking.page.route('**/fulfillment/stream**', (route) => route.abort());

        await tracking.open('dual');
        // 首帧 1 次；两次失败后退避 1s+2s，再等一次 10s 轮询
        await expect.poll(() => polls, { timeout: 25_000 }).toBeGreaterThanOrEqual(2);
        expect((await tracking.state())?.markers).toBe(2);
    });
});

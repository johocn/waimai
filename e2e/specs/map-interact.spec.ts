import { expect, test } from '../fixtures/tracking';

test.describe('地图与抽屉交互', () => {
    test('抽屉可折叠/展开', async ({ tracking }) => {
        await tracking.open('dual');
        await expect(tracking.timeline).toBeVisible();

        await tracking.handle.click();
        await expect(tracking.timeline).toBeHidden();
        await expect(tracking.urgeBtn.or(tracking.urged)).toHaveCount(0);

        await tracking.handle.click();
        await expect(tracking.timeline).toBeVisible();
    });

    test('关闭跟随后视野锁定，不再跟随骑手移动', async ({ tracking }) => {
        await tracking.open('moving');
        // 等待至少一次位置推送
        await expect.poll(async () => (await tracking.state())?.track, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
        expect((await tracking.state())?.follow).toBe(true);

        await tracking.followBtn.click();
        expect((await tracking.state())?.follow).toBe(false);
        const lockedCenter = (await tracking.state())?.center;

        await tracking.page.waitForTimeout(1200);
        const after = await tracking.state();
        expect(after?.follow).toBe(false);
        expect(after?.center).toEqual(lockedCenter);
        // 视野锁定但骑手位置仍在更新
        expect(after?.track).toBeGreaterThanOrEqual(2);

        await tracking.followBtn.click();
        expect((await tracking.state())?.follow).toBe(true);
    });

    test('催单：确认后按钮替换为已催单', async ({ tracking }) => {
        await tracking.open('urge');
        await expect(tracking.urgeBtn).toBeVisible();

        await tracking.urgeBtn.click();
        await tracking.page.locator('.uni-modal__btn_primary').click();

        await expect(tracking.urged).toBeVisible();
        await expect(tracking.urgeBtn).toHaveCount(0);
    });
});

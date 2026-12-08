import { expect, test } from '../fixtures/tracking';

// 视觉基线依赖腾讯地图瓦片与 Key，默认不跑。
// 执行：E2E_MAP_KEY=xxx E2E_SCREENSHOT=1 npx playwright test --config=e2e/playwright.config.ts map-visual
test.describe('地图视觉基线', () => {
    test.skip(!process.env.E2E_SCREENSHOT, '设置 E2E_SCREENSHOT=1 后执行地图截图回归');

    test('双坐标地图与底部抽屉', async ({ tracking }) => {
        await tracking.open('dual');
        await expect(tracking.map).toBeVisible();
        await tracking.page.waitForTimeout(2500); // 等待瓦片加载

        await expect(tracking.page).toHaveScreenshot('tracking-dual.png', {
            maxDiffPixelRatio: 0.005,
            mask: [tracking.page.locator('.rt__updated')],
        });
    });
});

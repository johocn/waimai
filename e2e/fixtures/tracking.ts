import { expect, test as base } from '@playwright/test';
import { TrackingPage } from '../pages/tracking.page';

/** 统一注入登录态与 E2E 开关，避免每个用例重复 addInitScript */
export const test = base.extend<{ tracking: TrackingPage }>({
    tracking: async ({ page }, use) => {
        await page.addInitScript(() => {
            localStorage.setItem('auth_token', 'e2e-token');
            localStorage.setItem('auth_userId', '1');
            localStorage.setItem('vendure_session_token', 'e2e-token');
            (window as any).__E2E__ = true;
        });
        await use(new TrackingPage(page));
    },
});

export { expect };

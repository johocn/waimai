import { defineConfig, devices } from '@playwright/test';

// 订单跟踪页 E2E（地图 + 真机前哨）
// 默认使用本地 dev server + 确定性 Mock 服务；也可用 E2E_BASE_URL 指向已部署环境。
const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5181/waimai/';
const MOCK_PORT = process.env.E2E_MOCK_PORT || '5199';
const USE_EXTERNAL = !!process.env.E2E_BASE_URL;

export default defineConfig({
    testDir: './specs',
    timeout: 45_000,
    expect: { timeout: 10_000 },
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    reporter: [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ],
    use: {
        baseURL: BASE_URL,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        locale: 'zh-CN',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                // 本机默认用已安装 Chrome；CI 可设 E2E_CHANNEL=chromium 使用 Playwright 浏览器
                channel: process.env.E2E_CHANNEL || 'chrome',
                viewport: { width: 390, height: 844 },
                deviceScaleFactor: 1,
            },
        },
    ],
    webServer: USE_EXTERNAL
        ? undefined
        : [
              {
                  command: 'node e2e/mock-server.mjs',
                  cwd: '..',
                  url: `http://127.0.0.1:${MOCK_PORT}/health`,
                  reuseExistingServer: true,
                  timeout: 30_000,
                  env: { E2E_MOCK_PORT: MOCK_PORT },
              },
              {
                  command: 'npm run dev:h5',
                  cwd: '..',
                  url: 'http://localhost:5181/waimai/',
                  reuseExistingServer: true,
                  timeout: 180_000,
                  env: {
                      VITE_API_URL: `http://127.0.0.1:${MOCK_PORT}`,
                      VITE_QQMAP_KEY: process.env.E2E_MAP_KEY || '',
                  },
              },
          ],
});

// 微信小程序 E2E 冒烟（Phase 3 骨架）
//
// 前置：
//   1. 安装微信开发者工具，并开启「设置 → 安全设置 → 服务端口」
//   2. npm run build:mp-weixin（本脚本默认会构建；已构建可设 MP_SKIP_BUILD=1）
//
// 运行：
//   npm run e2e:mp
//
// 可选环境变量：
//   WECHAT_CLI    开发者工具 CLI 路径（默认自动探测）
//   MP_PROJECT    小程序产物目录（默认 dist/build/mp-weixin）
//   MP_AUTO_PORT  自动化端口（默认 9420）
//   E2E_MOCK_PORT Mock 服务端口（默认 5199）
//   MP_SKIP_BUILD 设为 1 时跳过构建
//   MP_APPID      临时覆盖小程序 AppID（产物未配置 appid 时使用）
//
// 说明：本脚本只做开发者工具冒烟（页面可达、地图组件、10s 轮询、截图）。
// 地图手势、拨号、前后台、弱网等仍按《E2E 测试方案》走真机手工清单。
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import automator from 'miniprogram-automator';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = path.resolve(ROOT, process.env.MP_PROJECT || 'dist/build/mp-weixin');
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 5199);
const AUTO_PORT = Number(process.env.MP_AUTO_PORT || 9420);
const ARTIFACTS = path.join(ROOT, 'mp-e2e', 'artifacts');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function detectCli() {
    if (process.env.WECHAT_CLI) return process.env.WECHAT_CLI;
    const candidates = [
        'C:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat',
        'C:/Program Files/Tencent/微信web开发者工具/cli.bat',
        '/Applications/wechatwebdevtools.app/Contents/MacOS/cli',
    ];
    return candidates.find((p) => fs.existsSync(p)) || '';
}

async function mockHealthy() {
    try {
        const res = await fetch(`http://127.0.0.1:${MOCK_PORT}/health`);
        return res.ok;
    } catch (_e) {
        return false;
    }
}

async function ensureMockServer() {
    if (await mockHealthy()) return null;
    const proc = spawn(process.execPath, [path.join(ROOT, 'e2e', 'mock-server.mjs')], {
        env: { ...process.env, E2E_MOCK_PORT: String(MOCK_PORT) },
        stdio: 'inherit',
    });
    for (let i = 0; i < 50; i++) {
        await sleep(100);
        if (await mockHealthy()) return proc;
    }
    proc.kill();
    throw new Error(`Mock 服务启动失败（端口 ${MOCK_PORT}）`);
}

function buildMiniProgram() {
    if (process.env.MP_SKIP_BUILD) return;
    console.log('[mp-e2e] 构建 mp-weixin …');
    execSync('npm run build:mp-weixin', {
        cwd: ROOT,
        stdio: 'inherit',
        env: {
            ...process.env,
            VITE_API_URL: `http://127.0.0.1:${MOCK_PORT}`,
            VITE_QQMAP_KEY: process.env.E2E_MAP_KEY || '',
        },
    });
}

/** DevTools 访问 127.0.0.1 需要关闭合法域名校验 */
function patchProjectConfig() {
    const file = path.join(PROJECT, 'project.config.json');
    if (!fs.existsSync(file)) {
        throw new Error(`未找到 ${file}，请先执行 npm run build:mp-weixin`);
    }
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (process.env.MP_APPID) cfg.appid = process.env.MP_APPID;
    if (!cfg.appid || cfg.appid === 'touristappid') {
        throw new Error(
            `小程序 AppID 未配置（${file}）。\n` +
                '请在 src/manifest.json 的 mp-weixin.appid 填入真实 AppID 后重新构建，' +
                '或临时用 MP_APPID=wx... 运行本脚本。',
        );
    }
    cfg.setting = { ...(cfg.setting || {}), urlCheck: false };
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
}

function portOpen(port, timeout = 500) {
    return new Promise((resolve) => {
        const socket = net.connect({ host: '127.0.0.1', port });
        const done = (v) => {
            socket.destroy();
            resolve(v);
        };
        socket.once('connect', () => done(true));
        socket.once('error', () => done(false));
        socket.setTimeout(timeout, () => done(false));
    });
}

/**
 * Windows 下 automator.launch 直接 spawn cli.bat 容易失败：
 * 改为手动拉起 CLI（--auto-port），等端口就绪后 connect。
 */
async function connectByCli(cliPath, projectPath, port) {
    const args = ['auto', '--auto-port', String(port), '--project', projectPath];
    const child = spawn(`"${cliPath}"`, args.map((a) => `"${a}"`), {
        shell: true,
        stdio: 'ignore',
    });

    for (let i = 0; i < 120; i++) {
        await sleep(500);
        if (await portOpen(port)) {
            const miniProgram = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${port}` });
            return { miniProgram, cliProc: child };
        }
        if (child.exitCode != null) {
            throw new Error(`开发者工具 CLI 已退出（code ${child.exitCode}），未监听端口 ${port}`);
        }
    }
    child.kill();
    throw new Error(`等待自动化端口 ${port} 超时`);
}

async function main() {
    const cliPath = detectCli();
    if (!cliPath) {
        throw new Error(
            '未找到微信开发者工具 CLI。请安装后设置 WECHAT_CLI，或在开发者工具中开启服务端口。',
        );
    }

    buildMiniProgram();
    patchProjectConfig();
    const mockProc = await ensureMockServer();

    let miniProgram = null;
    let cliProc = null;
    try {
        console.log('[mp-e2e] 启动微信开发者工具自动化 …');
        try {
            miniProgram = await automator.launch({
                cliPath,
                projectPath: PROJECT,
                port: AUTO_PORT,
                trustProject: true,
            });
        } catch (_e) {
            // Windows 下直接 spawn cli.bat 常失败，退回手动拉起 + connect
            console.log('[mp-e2e] automator.launch 失败，改用 CLI 手动启动 …');
            const res = await connectByCli(cliPath, PROJECT, AUTO_PORT);
            miniProgram = res.miniProgram;
            cliProc = res.cliProc;
        }

        // 注入登录态，避免走短信登录
        await miniProgram.callWxMethod('setStorageSync', 'auth_token', 'e2e-token');
        await miniProgram.callWxMethod('setStorageSync', 'auth_userId', '1');
        await miniProgram.callWxMethod('setStorageSync', 'vendure_session_token', 'e2e-token');

        // polling 场景：GraphQL 快照随时间推进，用于验证 10s 轮询
        const page = await miniProgram.reLaunch('/pkg-order/pages/rider-tracking?code=polling');
        await sleep(1500);

        const sheet = await page.$('.rt__sheet');
        if (!sheet) throw new Error('未进入订单跟踪页（.rt__sheet 不存在）');

        const map = await page.$('map');
        if (!map) throw new Error('地图组件未渲染');

        const etaEl = await page.$('.rt__eta-value');
        if (!etaEl) throw new Error('ETA 节点未渲染');
        const etaBefore = await etaEl.text();

        // 跨过一次 10s 轮询
        await sleep(12_000);
        const etaAfterEl = await page.$('.rt__eta-value');
        const etaAfter = etaAfterEl ? await etaAfterEl.text() : '';
        if (!etaAfter || etaAfter === etaBefore) {
            throw new Error(`轮询未更新 ETA：${etaBefore} → ${etaAfter}`);
        }

        fs.mkdirSync(ARTIFACTS, { recursive: true });
        const shot = path.join(ARTIFACTS, `tracking-polling-${Date.now()}.png`);
        await miniProgram.screenshot({ path: shot });

        console.log(`[mp-e2e] ✓ 通过：${etaBefore} → ${etaAfter}`);
        console.log(`[mp-e2e] 截图：${shot}`);
    } finally {
        if (miniProgram) {
            try {
                await miniProgram.close();
            } catch (_e) {
                // noop
            }
        }
        if (cliProc) cliProc.kill();
        if (mockProc) mockProc.kill();
    }
}

main().catch((e) => {
    console.error(`[mp-e2e] ✗ ${e.message}`);
    process.exitCode = 1;
});

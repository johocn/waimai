// 唯一部署入口：校园外卖 H5 → 目标站点 /waimai/
//   node scripts/deploy-h5.mjs --site lindabang   # www.lindabang.cn（da 服务器）
//   node scripts/deploy-h5.mjs                    # www.yourbao.cn（joho 服务器）
// 两个站点渠道 token 不同，构建命令必须匹配（见 SITES）。
//
// 为什么必须走这里：2026-11-08 曾把本产物手工解包到 h.joho.cn 站点根，
// 覆盖了星枢统一关系中心（TAdmin），导致 www.youshop.cn 的 SSO 登录白屏。
// 目标目录现为 root 所有，手工 scp/tar 会 Permission denied；
// 本脚本会校验产物身份（__UNI__WAIMAI）与 base(/waimai/)，装错包直接中止。
//
// 用法：
//   node scripts/deploy-h5.mjs                 # 构建 + 部署 + 自检
//   node scripts/deploy-h5.mjs --skip-build    # 用现有 dist/build/h5 直接部署
//   node scripts/deploy-h5.mjs --dry-run       # 只构建+校验产物，不上服务器
// 环境变量：DEPLOY_HOST=SSH 别名（默认 joho）

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD = path.join(ROOT, "dist", "build", "h5");
const APP_ID = "__UNI__WAIMAI"; // 必须与 waimai/src/manifest.json 一致
const SITE_OWNER_TAG = "waimai（校园外卖 H5，nginx location /waimai/）";

/** 可选站点：不同域名对应不同渠道 token，构建时必须把 VITE_CHANNEL_TOKEN 固定成该站点的值 */
const SITES = {
  yourbao: {
    host: "joho",
    target: "/opt/1panel/apps/openresty/openresty/www/sites/e.joho.cn/yourbao/waimai",
    url: "https://www.yourbao.cn/waimai/",
    buildCmd: "npm run build:h5",
    channelToken: "cnx87ezvmjx8nn3bth6c",
  },
  lindabang: {
    host: "da",
    target: "/www/sites/www.lindabang.cn/index/waimai",
    url: "https://www.lindabang.cn/waimai/",
    buildCmd: "npm run build:h5:lindabang",
    channelToken: "mucvy29719vlfoo3sx9w",
  },
};

const args = process.argv.slice(2);
const flagSet = new Set(args);
const siteArg =
  process.env.DEPLOY_SITE ||
  (args.indexOf("--site") >= 0 ? args[args.indexOf("--site") + 1] : undefined) ||
  (args.find((a) => a.startsWith("--site=")) || "").split("=")[1] ||
  "yourbao";
const site = SITES[siteArg];
if (!site) {
  fail(`未知站点：${siteArg}（可选：${Object.keys(SITES).join(" / ")}）`);
}
const HOST = process.env.DEPLOY_HOST || site.host;
const TARGET = site.target;
const SITE_URL = site.url;
const SITE_ORIGIN = new URL(SITE_URL).origin;
const skipBuild = flagSet.has("--skip-build");
const dryRun = flagSet.has("--dry-run");
const SITE_OWNER = `站点归属：${SITE_OWNER_TAG}
禁止把本产物部署到站点根（那里是 TAdmin/星枢统一关系中心）
此文件由 waimai/scripts/deploy-h5.mjs 管理（site=${siteArg}）
`;

function sh(cmd) {
  const r = spawnSync(cmd, { shell: true, stdio: "inherit", cwd: ROOT });
  if (r.status !== 0) throw new Error(`命令失败(${r.status}): ${cmd}`);
}
function fail(msg) {
  console.error(`[deploy] ✗ ${msg}`);
  process.exit(1);
}

if (!skipBuild) {
  console.log(`[deploy] 构建 waimai H5（${siteArg}，渠道 ${site.channelToken}）…`);
  // 本地 .env.*.local 可能把 VITE_CHANNEL_TOKEN 覆盖成另一站点（曾把 lindabang 的 token 打进 yourbao 测试站），
  // 进程环境变量优先级高于 .env 文件，这里显式固定，产物校验再兜一层。
  process.env.VITE_CHANNEL_TOKEN = site.channelToken;
  sh(site.buildCmd);
}
if (!existsSync(path.join(BUILD, "index.html"))) fail(`未找到构建产物：${BUILD}`);

// 产物身份 + 路由 base 校验（base 必须 /waimai/，否则部署后全站 404）
const html = readFileSync(path.join(BUILD, "index.html"), "utf8");
const entry = (html.match(/assets\/index-[^"]+\.js/) || [])[0];
if (!entry) fail("index.html 未引用入口 JS");
if (!html.includes("/waimai/assets/")) fail("产物不是以 base=/waimai/ 构建，拒绝部署");
const entryJs = readFileSync(path.join(BUILD, entry), "utf8");
if (!entryJs.includes(APP_ID)) {
  fail(`产物 appId 不是 waimai(${APP_ID})，拒绝部署`);
}
// 渠道 token 必须与目标站点一致：混入其它站点 token 会把测试站指到生产渠道（或反之）
if (!entryJs.includes(site.channelToken)) {
  fail(`产物渠道 token 不是 ${siteArg}（期望 ${site.channelToken}），拒绝部署`);
}
const otherTokens = Object.values(SITES)
  .filter((s) => s !== site)
  .map((s) => s.channelToken)
  .filter(Boolean);
for (const t of otherTokens) {
  if (entryJs.includes(t)) fail(`产物混入了其它站点的渠道 token（${t}），拒绝部署`);
}
if (!readdirSync(path.join(BUILD, "assets")).some((f) => f.startsWith("waimai."))) {
  fail("产物缺少 waimai 分块，拒绝部署");
}
console.log(`[deploy] 产物校验通过：${entry} / appId=${APP_ID} / base=/waimai/`);

if (dryRun) {
  console.log("[deploy] --dry-run：仅校验，不部署");
  process.exit(0);
}

// 暂存：写入归属声明（中文在本地处理，避免远端编码问题）
const stage = mkdtempSync(path.join(tmpdir(), "waimai-h5-"));
cpSync(BUILD, stage, { recursive: true });
writeFileSync(path.join(stage, ".site-owner"), SITE_OWNER, "utf8");

const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
// 版本号：每次部署唯一（时间戳），页面 onShow 比对后提示刷新，
// 解决部署替换 hash 资源后旧页面 import 已删除 chunk 直接报错的问题（见 src/utils/app-version.ts）
writeFileSync(
  path.join(stage, "version.json"),
  JSON.stringify({ version: ts, builtAt: new Date().toISOString(), site: siteArg }, null, 2),
  "utf8",
);
const pkgName = `waimai-h5-${ts}.tgz`;
const pkgPath = path.join(tmpdir(), pkgName);
// Windows 下 PATH 可能先命中 Git 自带 GNU tar：它把 "C:\\..." 当远程主机（host:path）导致
// 「Cannot connect to C: resolve failed」。显式用系统 bsdtar，保证盘符路径按本地文件处理。
const tarBin = process.platform === "win32" && existsSync("C:\\Windows\\System32\\tar.exe")
  ? '"C:\\Windows\\System32\\tar.exe"'
  : "tar";
sh(`${tarBin} -czf "${pkgPath}" -C "${stage}" .`);
rmSync(stage, { recursive: true, force: true });

console.log(`[deploy] 上传 ${pkgName} → ${HOST}:/tmp/`);
sh(`scp "${pkgPath}" ${HOST}:/tmp/${pkgName}`);

const remote = `#!/bin/bash
set -e
TARGET=${TARGET}
PKG=/tmp/${pkgName}
TS=${ts}
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

# 1) 服务器侧二次校验身份与 base
tar -xzf "$PKG" -C "$STAGE"
ENTRY=$(grep -o 'assets/index-[^"]*\\.js' "$STAGE/index.html" | head -1)
grep -q '${APP_ID}' "$STAGE/$ENTRY" || { echo "[deploy] ✗ 包内不是 waimai 产物，中止"; exit 2; }
grep -q '/waimai/assets/' "$STAGE/index.html" || { echo "[deploy] ✗ base 不是 /waimai/，中止"; exit 2; }

# 2) 备份并原子替换
sudo rm -rf "$TARGET.bak-$TS"
if [ -d "$TARGET" ]; then sudo mv "$TARGET" "$TARGET.bak-$TS"; fi
sudo mkdir -p "$TARGET"
sudo tar -xzf "$PKG" -C "$TARGET"
sudo chown -R root:root "$TARGET"
sudo chmod -R go-w "$TARGET"

# 2.5) 旧 hash 资源保留 7 天：部署瞬间仍在跑的旧页面（微信/Safari 缓存 index.html）
#      点路由会 import 旧的 chunk，直接删掉就是「Failed to fetch dynamically imported module」白屏。
#      只合并 7 天内更新过的旧资源，避免无限堆积；同名文件以新产物为准。
if [ -d "$TARGET.bak-$TS/assets" ] && [ -d "$TARGET/assets" ]; then
  kept=0
  for f in "$TARGET.bak-$TS"/assets/*; do
    [ -f "$f" ] || continue
    name=$(basename "$f")
    [ -f "$TARGET/assets/$name" ] && continue
    if [ -n "$(find "$f" -mtime -7 -print -quit)" ]; then
      sudo cp -p "$f" "$TARGET/assets/$name"
      kept=$((kept+1))
    fi
  done
  echo "[deploy] 保留旧资源 $kept 个（7 天内，供旧页面平滑刷新）"
fi

# 3) 自检：入口 200 / 入口 JS 200 / 标题
ok=1
code=$(curl -s -o /dev/null -w '%{http_code}' ${SITE_URL}) || code=000
[ "$code" = "200" ] || ok=0
JS=$(curl -fsS ${SITE_URL} | grep -o 'waimai/assets/index-[^"]*\\.js' | head -1)
[ -n "$JS" ] && curl -fsS -o /dev/null "${SITE_ORIGIN}/$JS" || ok=0
# 版本文件必须可读：页面 onShow 依赖它判断是否需要提示刷新
curl -fsS -o /dev/null "${SITE_URL}version.json" || ok=0
if [ "$ok" != "1" ]; then
  echo "[deploy] ✗ 自检失败，自动回滚"
  sudo rm -rf "$TARGET"
  [ -d "$TARGET.bak-$TS" ] && sudo mv "$TARGET.bak-$TS" "$TARGET"
  exit 3
fi

# 4) 只保留最近 3 份备份
ls -dt "$TARGET".bak-* 2>/dev/null | tail -n +4 | xargs -r sudo rm -rf
echo "[deploy] ✓ 已部署并通过自检；备份：$TARGET.bak-$TS"
`;
const b64 = Buffer.from(remote, "utf8").toString("base64");
sh(`ssh ${HOST} "echo ${b64} | base64 -d | bash"`);
console.log(`[deploy] 完成。回滚：sudo rm -rf ${TARGET} && sudo mv ${TARGET}.bak-${ts} ${TARGET}`);

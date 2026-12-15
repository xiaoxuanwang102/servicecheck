import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const playwrightCore = process.env.PLAYWRIGHT_CORE_PATH ||
  '/Users/wangxiaoxuan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core/index.mjs';
const { chromium } = await import(`file://${playwrightCore}`);
const cacheRoot = path.join(process.env.HOME || '', 'Library/Caches/ms-playwright');
const shellDir = readdirSync(cacheRoot)
  .filter((name) => name.startsWith('chromium_headless_shell-'))
  .sort()
  .at(-1);
if (!shellDir) throw new Error('未找到 Playwright Chromium');
const executablePath = path.join(cacheRoot, shellDir, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
if (!existsSync(executablePath)) throw new Error(`浏览器不存在：${executablePath}`);

const baseUrl = process.env.SERVICECHECK_ACCEPTANCE_URL || 'http://localhost:3010';
const acceptanceDir = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const page = await context.newPage();

try {
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  const homeText = await page.locator('body').innerText();
  for (const expected of [
    '作品集公开体验',
    '请勿上传真实敏感客户资料',
    '示例和历史报告无需 Key',
    '仅在 Redis 加密临存两小时',
  ]) {
    if (!homeText.includes(expected)) throw new Error(`首页缺少公开体验提示：${expected}`);
  }
  await page.screenshot({
    path: path.join(acceptanceDir, '01-public-demo-notice.png'),
    fullPage: true,
  });

  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });
  const settingsText = await page.locator('body').innerText();
  for (const expected of [
    '这是作品集公开体验',
    '请使用个人测试 Key',
    '不要上传真实客户资料',
    '仅加密临存两小时',
    '到期或服务重启后请重新配置',
  ]) {
    if (!settingsText.includes(expected)) throw new Error(`设置页缺少公开体验提示：${expected}`);
  }
  await page.screenshot({
    path: path.join(acceptanceDir, '02-settings-safety-notice.png'),
    fullPage: true,
  });

  const result = {
    checkedAt: new Date().toISOString(),
    baseUrl,
    assertions: {
      portfolioDemoLabelVisible: true,
      noKeyExampleEntryVisible: true,
      twoHourTemporaryKeyNoticeVisible: true,
      sensitiveDataWarningVisible: true,
      restartRequiresKeyReconfigurationVisible: true,
      productionHttpsRuntimeVerified: baseUrl.startsWith('https://'),
    },
  };
  writeFileSync(
    path.join(acceptanceDir, 'browser-verification.json'),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}

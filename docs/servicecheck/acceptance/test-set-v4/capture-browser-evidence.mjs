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

const acceptanceDir = path.dirname(fileURLToPath(import.meta.url));
const baseUrl = process.env.SERVICECHECK_ACCEPTANCE_URL || 'http://localhost:3010';
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const page = await context.newPage();

try {
  await page.goto(`${baseUrl}/projects`, { waitUntil: 'networkidle' });
  const projectLink = page.locator('a[href^="/projects/"]').first();
  if (!await projectLink.count()) throw new Error('项目列表没有可进入的示例项目');
  await projectLink.click();
  await page.waitForLoadState('networkidle');
  const body = await page.locator('body').innerText();
  for (const expected of ['运行基线评测', '12 个公开案例', '8 个隐藏案例']) {
    if (!body.includes(expected)) throw new Error(`项目详情缺少 v4 文案：${expected}`);
  }
  await page.screenshot({ path: path.join(acceptanceDir, 'project-v4-baseline.png'), fullPage: true });
  const result = {
    checkedAt: new Date().toISOString(),
    url: page.url(),
    assertions: {
      exampleProjectReachable: true,
      publicCaseCountVisible: 12,
      hiddenCaseCountVisible: 8,
      baselineActionVisible: true,
      providerKeyEntered: false,
    },
  };
  writeFileSync(path.join(acceptanceDir, 'browser-verification.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}

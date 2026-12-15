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
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const page = await context.newPage();

try {
  await page.goto('http://localhost:3010/settings', { waitUntil: 'networkidle' });
  const settingsText = await page.locator('body').innerText();
  await page.screenshot({ path: path.join(acceptanceDir, '01-provider-credentials.png'), fullPage: true });
  for (const expected of [
    'OpenAI API Key',
    'Anthropic Claude API Key',
    'DeepSeek API Key',
    '阿里云百炼 Qwen（中国大陆）',
    '阿里云百炼 Qwen（国际）',
    '请求只会发往所选供应商的官方服务',
  ]) {
    if (!settingsText.includes(expected)) throw new Error(`设置页缺少：${expected}`);
  }
  await page.goto('http://localhost:3010/projects', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '新建项目' }).click();
  await page.getByLabel('模型供应商').selectOption('deepseek');
  const modelOptions = await page.getByLabel('模型').locator('option').allTextContents();
  if (!modelOptions.includes('DeepSeek Flash') || !modelOptions.includes('DeepSeek V4 Pro')) {
    throw new Error('项目模型白名单未显示 DeepSeek 当前模型');
  }
  const dialogText = await page.getByRole('dialog').innerText();
  if (!dialogText.includes('只连接系统固定的官方地址')) {
    throw new Error('项目创建页缺少固定官方地址说明');
  }
  if (dialogText.includes('Base URL') || dialogText.includes('自定义地址')) {
    throw new Error('项目创建页意外暴露自定义地址入口');
  }
  await page.screenshot({ path: path.join(acceptanceDir, '02-project-provider-model.png'), fullPage: true });

  const result = {
    checkedAt: new Date().toISOString(),
    settingsUrl: 'http://localhost:3010/settings',
    projectsUrl: 'http://localhost:3010/projects',
    assertions: {
      fiveIndependentCredentialSlots: true,
      dashscopeRegionChoiceExplicit: true,
      officialEndpointCopyVisible: true,
      deepSeekModelAllowlistVisible: true,
      customBaseUrlAbsent: true,
      plaintextKeyEntered: false,
    },
  };
  writeFileSync(path.join(acceptanceDir, 'browser-verification.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}

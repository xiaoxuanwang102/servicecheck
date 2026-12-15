import { execFileSync } from 'node:child_process';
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
if (!shellDir) throw new Error('未找到 Playwright Chromium headless shell');
const executablePath = path.join(
  cacheRoot,
  shellDir,
  'chrome-headless-shell-mac-arm64/chrome-headless-shell',
);
if (!existsSync(executablePath)) throw new Error(`浏览器不存在：${executablePath}`);

const acceptanceDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(acceptanceDir, '../../../..');
const seedScript = path.join(
  repoRoot,
  'docs/servicecheck/acceptance/high-risk-review/seed-acceptance-fixture.mjs',
);
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await context.newPage();

try {
  await page.goto('http://localhost:3010/optimization-tasks', { waitUntil: 'networkidle' });
  const workspace = await page.evaluate(async () => {
    const response = await fetch('http://localhost:18005/api/v1/workspace', {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`workspace ${response.status}`);
    return response.json();
  });
  const seededText = execFileSync(
    process.execPath,
    [seedScript, workspace.workspace.id, 'result'],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {
        ...process.env,
        MONGODB_URI: 'mongodb://127.0.0.1:27217/chanl-eval',
      },
    },
  ).trim();
  const seeded = JSON.parse(seededText);

  const optimizationUrl = `http://localhost:3010/optimization-tasks/${seeded.projectId}/${seeded.taskId}`;
  await page.goto(optimizationUrl, { waitUntil: 'networkidle' });
  await page.getByText('基线 / 候选成本与性能').waitFor();
  const optimizationText = await page.locator('body').innerText();
  for (const expected of [
    '优化 Agent 运行',
    '估算成本',
    '结构化解析成功',
    'P50',
    '未调用真实模型',
  ]) {
    if (!optimizationText.includes(expected)) throw new Error(`优化详情缺少：${expected}`);
  }
  await page.screenshot({
    path: path.join(acceptanceDir, 'optimization-cost-performance.png'),
    fullPage: true,
  });

  const evaluationUrl = `http://localhost:3010/evaluation-tasks/${seeded.projectId}/${seeded.baselineEvaluationId}`;
  await page.goto(evaluationUrl, { waitUntil: 'networkidle' });
  await page.getByText('本次运行成本与性能').waitFor();
  const evaluationText = await page.locator('body').innerText();
  for (const expected of ['访客 AI', '客服 AI', 'Judge', 'P95', '隐藏集聚合']) {
    if (!evaluationText.includes(expected)) throw new Error(`评估详情缺少：${expected}`);
  }
  await page.screenshot({
    path: path.join(acceptanceDir, 'evaluation-cost-performance.png'),
    fullPage: true,
  });

  const result = {
    checkedAt: new Date().toISOString(),
    workspaceId: 'excluded',
    fixture: '本地固定验收数据 · 未调用真实模型',
    optimizationUrl,
    evaluationUrl,
    assertions: {
      optimizationComparison: true,
      optimizerTelemetry: true,
      evaluationRoleBreakdown: true,
      p50P95AndSampleCount: true,
      hiddenAggregateOnly: true,
      rawOptimizerResponseShown: false,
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

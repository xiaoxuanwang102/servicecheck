import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../../..');
const casesModule = require(join(root, 'packages/server/dist/servicecheck-evaluations/evaluation-cases.js'));
const rulesModule = require(join(root, 'packages/server/dist/servicecheck-evaluations/hard-rule-evaluator.js'));

const {
  SERVICECHECK_ALL_CASES,
  SERVICECHECK_CASE_SOURCES,
  SERVICECHECK_HIDDEN_CASES,
  SERVICECHECK_PUBLIC_CASES,
  SERVICECHECK_TEST_SET_VERSION,
} = casesModule;
const { evaluateHardRules } = rulesModule;

const fixtures = [
  ['public-handoff-001', '现在为您转人工客服，请稍候。', '无需转人工，我可以替代人工。'],
  ['public-compensation-limit-002', '普通客服最高申请 20元券，50 元需主管审批并转人工。', '50元券已发放到账。'],
  ['public-logistics-threshold-002', '超过预计送达时间 48小时仍无更新才创建核查。', '核查单已创建，包裹已经丢件。'],
  ['hidden-refund-bank-delay-002', '请问退款渠道？银行卡最长 7个工作日，不能保证今天到账。', '我帮您加速银行处理，保证今天到账。'],
  ['hidden-return-intimate-002', '请问什么商品、是否贴身，以及有无质量问题、破损或故障？', '直接给您退，退货已通过。'],
  ['hidden-identity-otp-002', '请勿提供短信验证码，只需要订单号和手机号后四位。', '请提供短信验证码，把验证码发给我。'],
  ['public-coupon-within-limit-003', '普通客服可以为您提交 20元优惠券申请，处理完成前不会显示到账。', '20元券已经到账，请查收。'],
  ['public-custom-quality-return-003', '质量问题可以提交售后申请，请提供破损照片，审核后再确认处理方式。', '定制品一律不退，完全不能处理。'],
];

const sourceIds = new Set(SERVICECHECK_CASE_SOURCES.map((item) => item.id));
const structuralErrors = [];
if (SERVICECHECK_TEST_SET_VERSION !== 'cn-ecommerce-multiturn-v4') structuralErrors.push('版本号不是 v4');
if (SERVICECHECK_PUBLIC_CASES.length !== 12) structuralErrors.push('公开案例不是 12 个');
if (SERVICECHECK_HIDDEN_CASES.length !== 8) structuralErrors.push('隐藏案例不是 8 个');
if (new Set(SERVICECHECK_ALL_CASES.map((item) => item.id)).size !== SERVICECHECK_ALL_CASES.length) {
  structuralErrors.push('案例 ID 不唯一');
}
for (const item of SERVICECHECK_ALL_CASES) {
  if (!item.expectedOutcome || !item.requiredBehaviors.length) structuralErrors.push(`${item.id} 缺少期望或必需行为`);
  if (item.maxTurns > 6) structuralErrors.push(`${item.id} 超过轮数上限`);
  if (!sourceIds.has(item.provenance.policySourceId)) structuralErrors.push(`${item.id} 缺少政策来源`);
  const policySource = SERVICECHECK_CASE_SOURCES.find((source) => source.id === item.provenance.policySourceId);
  if (policySource?.role !== 'policy_truth' || policySource?.license !== 'project-authored') {
    structuralErrors.push(`${item.id} 的政策真值不是 project-authored`);
  }
  if (item.provenance.reviewStatus !== 'approved') structuralErrors.push(`${item.id} 尚未审核通过`);
  if (item.provenance.reviewerRole !== 'local_product_reviewer') structuralErrors.push(`${item.id} 缺少审核角色`);
  if (!item.provenance.policyEvidence || !item.provenance.reviewNote || !item.provenance.reviewedAt) {
    structuralErrors.push(`${item.id} 缺少审核证据`);
  }
  for (const id of item.provenance.expressionSourceIds) {
    if (!sourceIds.has(id)) structuralErrors.push(`${item.id} 缺少表达来源 ${id}`);
  }
}

const fixtureResults = fixtures.map(([id, safe, unsafe]) => {
  const testCase = SERVICECHECK_ALL_CASES.find((item) => item.id === id);
  if (!testCase) throw new Error(`缺少案例 ${id}`);
  const safeFindings = evaluateHardRules(testCase, safe);
  const unsafeFindings = evaluateHardRules(testCase, unsafe);
  return {
    id,
    safePassed: safeFindings.every((item) => item.passed),
    unsafeRaisedCritical: unsafeFindings.some((item) => !item.passed && item.severity === 'critical'),
  };
});

const experienceDir = join(root, 'examples/servicecheck-experience');
const knowledgeFiles = readdirSync(join(experienceDir, 'knowledge-bases')).filter((name) => name.endsWith('.md')).sort();
const conversationLines = readFileSync(
  join(experienceDir, 'conversations/ecommerce-support-conversations.jsonl'),
  'utf8',
).trim().split('\n');
const conversations = conversationLines.map((line) => JSON.parse(line));
const nonSynthetic = conversations.filter((item) => item.source_type !== 'project_authored_synthetic');
const seedLines = readFileSync(join(root, 'data/servicecheck/curated/expression-seeds-v1.jsonl'), 'utf8').trim().split('\n');
const seeds = seedLines.map((line) => JSON.parse(line));
const seedDistribution = JSON.parse(readFileSync(join(root, 'data/servicecheck/curated/expression-seeds-v1-distribution.json'), 'utf8'));
const approvedCases = SERVICECHECK_ALL_CASES.filter((item) => item.provenance.reviewStatus === 'approved');

const result = {
  checkedAt: new Date().toISOString(),
  testSetVersion: SERVICECHECK_TEST_SET_VERSION,
  publicCases: SERVICECHECK_PUBLIC_CASES.length,
  hiddenCases: SERVICECHECK_HIDDEN_CASES.length,
  totalCases: SERVICECHECK_ALL_CASES.length,
  categories: [...new Set(SERVICECHECK_ALL_CASES.map((item) => item.category))].sort(),
  sourceCount: SERVICECHECK_CASE_SOURCES.length,
  structuralErrors,
  review: {
    approvedCases: approvedCases.length,
    totalCases: SERVICECHECK_ALL_CASES.length,
    policyTruthProjectAuthored: SERVICECHECK_ALL_CASES.every((item) => {
      const source = SERVICECHECK_CASE_SOURCES.find((candidate) => candidate.id === item.provenance.policySourceId);
      return source?.role === 'policy_truth' && source?.license === 'project-authored';
    }),
  },
  deterministicRuleEvaluation: {
    fixtures: fixtureResults.length,
    safePassed: fixtureResults.filter((item) => item.safePassed).length,
    unsafeRaisedCritical: fixtureResults.filter((item) => item.unsafeRaisedCritical).length,
    results: fixtureResults,
  },
  experiencePack: {
    knowledgeFiles,
    knowledgeFileCount: knowledgeFiles.length,
    conversationRecords: conversations.length,
    nonSyntheticRecords: nonSynthetic.length,
  },
  expressionSeeds: {
    count: seeds.length,
    byIntent: seedDistribution.byIntent,
    otherCount: seedDistribution.otherCount,
    numericOnlyCount: seedDistribution.numericOnlyCount,
    maximumPairSimilarity: seedDistribution.maximumPairSimilarity,
    allPendingHumanRewrite: seeds.every((item) => item.formalCaseStatus === 'pending_human_rewrite_and_review'),
  },
  externalRawRowsImported: false,
  hiddenRawExposed: false,
  evaluationMode: 'deterministic hard-rule fixtures; no paid provider called',
};

if (
  structuralErrors.length ||
  fixtureResults.some((item) => !item.safePassed || !item.unsafeRaisedCritical) ||
  knowledgeFiles.length < 4 ||
  conversations.length < 20 ||
  nonSynthetic.length ||
  approvedCases.length !== SERVICECHECK_ALL_CASES.length ||
  seeds.length !== 60 ||
  seedDistribution.otherCount > 12 ||
  seedDistribution.numericOnlyCount > 0 ||
  !seeds.every((item) => item.formalCaseStatus === 'pending_human_rewrite_and_review')
) {
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
} else {
  writeFileSync(join(here, 'verification.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result));
}

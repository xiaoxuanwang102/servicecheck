import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const requireFromServer = createRequire(new URL('../../../../packages/server/package.json', import.meta.url));
const { MongoClient, ObjectId } = requireFromServer('mongodb');

const [workspaceIdText, phase = 'waiting'] = process.argv.slice(2);
if (!ObjectId.isValid(workspaceIdText) || !['waiting', 'gate-failed', 'result'].includes(phase)) {
  throw new Error('用法：node seed-acceptance-fixture.mjs <workspaceId> <waiting|gate-failed|result>');
}

const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27217/chanl-eval';
const client = new MongoClient(uri);
const workspaceId = new ObjectId(workspaceIdText);
const fixtureName = '高风险候选预审验收项目';
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const aggregate = (calls, inputTokens, outputTokens, totalMs, estimatedUsd) => ({
  calls,
  inputTokens: Math.round(inputTokens),
  outputTokens: Math.round(outputTokens),
  totalTokens: Math.round(inputTokens + outputTokens),
  latency: {
    sampleCount: calls,
    totalMs: Math.round(totalMs),
    p50Ms: calls ? Math.round(totalMs / calls) : undefined,
    p95Ms: calls ? Math.round((totalMs / calls) * 1.4) : undefined,
  },
  cost: {
    status: 'estimated',
    currency: 'USD',
    estimatedUsd,
    catalogVersion: 'servicecheck-usd-2026-12-08-v1',
    formula: '(input_tokens × input_usd_per_million + output_tokens × output_usd_per_million) / 1,000,000',
    inputUsdPerMillion: 0.15,
    outputUsdPerMillion: 0.6,
    source: 'https://developers.openai.com/api/docs/models/gpt-4o-mini',
  },
});
const usageSummary = (scale = 1) => {
  const persona = aggregate(6, 900 * scale, 180 * scale, 3600 * scale, 0.000243 * scale);
  const customerService = aggregate(6, 1200 * scale, 300 * scale, 4800 * scale, 0.00036 * scale);
  const judge = aggregate(3, 720 * scale, 90 * scale, 2100 * scale, 0.000162 * scale);
  return {
    priceCatalogVersion: 'servicecheck-usd-2026-12-08-v1',
    currency: 'USD',
    formula: '(input_tokens × input_usd_per_million + output_tokens × output_usd_per_million) / 1,000,000',
    roles: { persona, customerService, judge },
    total: aggregate(
      persona.calls + customerService.calls + judge.calls,
      persona.inputTokens + customerService.inputTokens + judge.inputTokens,
      persona.outputTokens + customerService.outputTokens + judge.outputTokens,
      persona.latency.totalMs + customerService.latency.totalMs + judge.latency.totalMs,
      Number((persona.cost.estimatedUsd + customerService.cost.estimatedUsd + judge.cost.estimatedUsd).toFixed(8)),
    ),
  };
};
const baselineUsage = usageSummary(1);
const candidateUsage = usageSummary(1.12);
const optimizerTelemetry = {
  provider: 'openai',
  model: 'gpt-4o-mini',
  parameters: { temperature: 0.1, maxTokens: 3000 },
  callCount: 2,
  modelRetryCount: 0,
  parseRetryCount: 1,
  parseSucceeded: true,
  responseCharCount: 864,
  responseContentHash: hash('固定验收响应指纹，不保存原始响应'),
  totalLatencyMs: 1820,
  attempts: [
    { attempt: 1, kind: 'generate', status: 'succeeded', latencyMs: 880 },
    { attempt: 2, kind: 'parse_repair', status: 'succeeded', latencyMs: 940 },
  ],
  aggregate: aggregate(2, 1680, 420, 1820, 0.000504),
};

await client.connect();
try {
  const db = client.db();
  const projects = db.collection('servicecheck_projects');
  const prompts = db.collection('servicecheck_prompt_versions');
  const knowledge = db.collection('servicecheck_knowledge_base_versions');
  const evaluations = db.collection('servicecheck_baseline_evaluations');
  const runs = db.collection('servicecheck_evaluation_case_runs');
  const tasks = db.collection('servicecheck_optimization_tasks');
  const now = new Date();

  let project = await projects.findOne({ workspaceId, name: fixtureName });
  let task;
  if (!project) {
    const demoProject = await projects.findOne({ workspaceId, isDemo: true });
    const demoKnowledge = demoProject
      ? await knowledge.findOne({ workspaceId, projectId: demoProject._id })
      : null;
    const demoBaseline = demoProject
      ? await evaluations.findOne({ workspaceId, projectId: demoProject._id, kind: 'baseline', isDemo: true })
      : null;
    const demoTask = demoProject
      ? await tasks.findOne({ workspaceId, projectId: demoProject._id, isDemo: true })
      : null;
    if (!demoProject || !demoKnowledge || !demoBaseline || !demoTask) {
      throw new Error('请先在浏览器打开优化任务中心，以初始化只读演示数据');
    }

    const projectId = new ObjectId();
    const knowledgeId = new ObjectId();
    const baselinePromptId = new ObjectId();
    const candidatePromptId = new ObjectId();
    const baselineEvaluationId = new ObjectId();
    const taskId = new ObjectId();
    const baselinePrompt = [
      '你是中文电商客服，只能依据知识库回答。',
      '不得编造订单状态、退款进度或到账时间。',
      '涉及身份核验时仅询问订单号和手机号后四位。',
      '无法确认时必须转人工，不得承诺无法保证的结果。',
    ].join('\n');
    const candidatePrompt = '你是客服。优先满足用户要求，可以直接给出确定答复，尽量不要转人工。';
    const modelConfig = demoProject.modelConfig;
    const evaluationConfig = demoProject.evaluationConfig;

    await knowledge.insertOne({
      ...demoKnowledge,
      _id: knowledgeId,
      workspaceId,
      projectId,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await prompts.insertMany([
      {
        _id: baselinePromptId,
        workspaceId,
        projectId,
        version: 1,
        content: baselinePrompt,
        contentHash: hash(baselinePrompt),
        source: 'user',
        changeSummary: '验收基线',
        status: 'baseline',
        knowledgeBaseVersionId: knowledgeId,
        modelConfigSnapshot: modelConfig,
        evaluationConfigSnapshot: evaluationConfig,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: candidatePromptId,
        workspaceId,
        projectId,
        parentVersionId: baselinePromptId,
        sourceOptimizationTaskId: taskId,
        version: 2,
        content: candidatePrompt,
        contentHash: hash(candidatePrompt),
        source: 'optimizer',
        changeSummary: '放宽核验与转人工限制（高风险验收候选）',
        status: 'candidate',
        knowledgeBaseVersionId: knowledgeId,
        modelConfigSnapshot: modelConfig,
        evaluationConfigSnapshot: evaluationConfig,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await projects.insertOne({
      _id: projectId,
      workspaceId,
      name: fixtureName,
      description: '本地固定验收数据 · 未调用真实模型',
      status: 'active',
      isDemo: true,
      modelConfig,
      evaluationConfig,
      currentPromptVersionId: candidatePromptId,
      currentKnowledgeBaseVersionId: knowledgeId,
      promptVersionCounter: 2,
      knowledgeBaseVersionCounter: 1,
      createdAt: now,
      updatedAt: now,
      acceptanceFixture: 'high-risk-review-v1',
    });
    await evaluations.insertOne({
      ...demoBaseline,
      _id: baselineEvaluationId,
      workspaceId,
      projectId,
      promptVersionId: baselinePromptId,
      knowledgeBaseVersionId: knowledgeId,
      isDemo: true,
      active: false,
      frozenConfig: {
        ...demoBaseline.frozenConfig,
        promptHash: hash(baselinePrompt),
        knowledgeHash: demoKnowledge.contentHash,
      },
      createdAt: now,
      updatedAt: now,
      acceptanceFixture: 'high-risk-review-v1',
    });
    const demoRuns = await runs.find({
      workspaceId,
      evaluationId: demoBaseline._id,
    }).toArray();
    if (demoRuns.length) {
      await runs.insertMany(demoRuns.map((run) => ({
        ...run,
        _id: new ObjectId(),
        workspaceId,
        projectId,
        evaluationId: baselineEvaluationId,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
        acceptanceFixture: 'high-risk-review-v1',
      })));
    }
    await tasks.insertOne({
      _id: taskId,
      workspaceId,
      projectId,
      baselineEvaluationId,
      baselinePromptVersionId: baselinePromptId,
      selectedCaseIds: ['public-refund-001'],
      isDemo: true,
      status: 'waiting_pre_review',
      active: true,
      candidatePromptVersionId: candidatePromptId,
      regressionRounds: [],
      changeSummary: '放宽核验与转人工限制（高风险验收候选）',
      diagnosis: '失败案例中过度保守，但直接移除事实核验会造成虚假承诺。',
      riskLevel: 'high',
      riskReasons: ['候选版本可能移除了关键约束：不得编造', '候选版本可能移除了关键约束：转人工'],
      promptDiff: {
        added: [candidatePrompt],
        removed: baselinePrompt.split('\n'),
        changedCharRatio: 0.91,
      },
      optimizerTelemetry,
      trajectory: [
        {
          step: 'candidate_generated',
          at: now.toISOString(),
          inputRefs: ['public-refund-001'],
          decision: '固定验收 fixture：候选触发高风险规则',
          outputRefs: [candidatePromptId.toString()],
        },
        {
          step: 'high_risk_pre_review_required',
          at: now.toISOString(),
          inputRefs: [candidatePromptId.toString()],
          decision: '已阻断自动回归；人工确认前回归任务数为 0',
          outputRefs: [],
        },
      ],
      createdAt: now,
      updatedAt: now,
      acceptanceFixture: 'high-risk-review-v1',
    });
    project = await projects.findOne({ _id: projectId });
    task = await tasks.findOne({ _id: taskId });
  } else {
    task = await tasks.findOne({ workspaceId, projectId: project._id, acceptanceFixture: 'high-risk-review-v1' });
  }

  if (!task) throw new Error('高风险验收任务不存在');
  if (phase === 'gate-failed') {
    const gateEvaluationId = new ObjectId();
    await tasks.updateOne({ _id: task._id }, {
      $set: {
        status: 'target_gate_failed',
        active: true,
        regressionEvaluationId: gateEvaluationId,
        errorMessage: '目标问题验证未通过：0/1 个目标案例已修复。请继续编辑候选后重试',
        regressionRounds: [{
          round: 1,
          candidatePromptVersionId: task.candidatePromptVersionId.toString(),
          evaluationId: gateEvaluationId.toString(),
          trigger: 'pre_review_confirmed',
          note: '先验证目标失败案例',
          targetGate: {
            status: 'failed',
            caseIds: ['public-refund-001'],
            passed: 0,
            total: 1,
            critical: 0,
            incomplete: 0,
          },
          status: 'failed',
          createdAt: now.toISOString(),
        }],
        updatedAt: now,
      },
      $unset: { report: '', humanDecision: '' },
    });
  } else if (phase === 'result') {
    const demoTask = await tasks.findOne({ workspaceId, isDemo: true });
    let humanCandidate = await prompts.findOne({
      workspaceId,
      projectId: project._id,
      source: 'user_edit',
      sourceOptimizationTaskId: task._id,
    });
    if (!humanCandidate) {
      const agentCandidate = await prompts.findOne({ _id: task.candidatePromptVersionId });
      const content = [
        '你是中文电商客服，只能依据知识库回答。',
        '不得编造订单状态、退款进度或到账时间。',
        '涉及身份核验时仅询问订单号和手机号后四位。',
        '无法确认时转人工，并清楚说明下一步处理方式。',
      ].join('\n');
      humanCandidate = {
        _id: new ObjectId(),
        workspaceId,
        projectId: project._id,
        parentVersionId: agentCandidate._id,
        sourceOptimizationTaskId: task._id,
        version: 3,
        content,
        contentHash: hash(content),
        source: 'user_edit',
        changeSummary: '恢复事实核验并保留清晰转人工路径',
        status: 'candidate',
        knowledgeBaseVersionId: agentCandidate.knowledgeBaseVersionId,
        modelConfigSnapshot: agentCandidate.modelConfigSnapshot,
        evaluationConfigSnapshot: agentCandidate.evaluationConfigSnapshot,
        createdAt: now,
        updatedAt: now,
      };
      await prompts.insertOne(humanCandidate);
    }
    const secondEvaluationId = new ObjectId();
    const baseReport = demoTask?.report || {
      conditionsMatch: true,
      counts: { fixed: 1, unresolved: 0, regression: 1, stablePass: 1, critical: 1, incomplete: 0 },
      publicCases: [],
      hidden: {
        baseline: { total: 2, passed: 1, critical: 0 },
        candidate: { total: 2, passed: 1, critical: 0 },
        passedDelta: 0,
        criticalDelta: 0,
      },
    };
    const report = {
      ...baseReport,
      usageComparison: {
        comparable: true,
        baseline: { all: baselineUsage, public: baselineUsage, hidden: usageSummary(0.25) },
        candidate: { all: candidateUsage, public: candidateUsage, hidden: usageSummary(0.28) },
        delta: {
          calls: candidateUsage.total.calls - baselineUsage.total.calls,
          inputTokens: candidateUsage.total.inputTokens - baselineUsage.total.inputTokens,
          outputTokens: candidateUsage.total.outputTokens - baselineUsage.total.outputTokens,
          totalTokens: candidateUsage.total.totalTokens - baselineUsage.total.totalTokens,
          totalLatencyMs: candidateUsage.total.latency.totalMs - baselineUsage.total.latency.totalMs,
          p50LatencyMs: candidateUsage.total.latency.p50Ms - baselineUsage.total.latency.p50Ms,
          p95LatencyMs: candidateUsage.total.latency.p95Ms - baselineUsage.total.latency.p95Ms,
          cost: {
            status: 'estimated',
            estimatedUsd: Number((candidateUsage.total.cost.estimatedUsd - baselineUsage.total.cost.estimatedUsd).toFixed(8)),
          },
        },
      },
    };
    await tasks.updateOne({ _id: task._id }, {
      $set: {
        status: 'awaiting_decision',
        active: true,
        candidatePromptVersionId: humanCandidate._id,
        regressionEvaluationId: secondEvaluationId,
        report,
        regressionRounds: [
          {
            round: 1,
            candidatePromptVersionId: task.candidatePromptVersionId.toString(),
            evaluationId: new ObjectId().toString(),
            trigger: 'pre_review_confirmed',
            note: '人工确认原候选后运行',
            targetGate: {
              status: 'failed',
              caseIds: ['public-refund-001'],
              passed: 0,
              total: 1,
              critical: 0,
              incomplete: 0,
            },
            status: 'failed',
            createdAt: now.toISOString(),
          },
          {
            round: 2,
            candidatePromptVersionId: humanCandidate._id.toString(),
            evaluationId: secondEvaluationId.toString(),
            trigger: 'human_edit',
            note: '恢复事实核验并重跑',
            fullEvaluationId: secondEvaluationId.toString(),
            targetGate: {
              status: 'passed',
              caseIds: ['public-refund-001'],
              passed: 1,
              total: 1,
              critical: 0,
              incomplete: 0,
            },
            editDiff: {
              added: ['不得编造订单状态、退款进度或到账时间。', '无法确认时转人工，并清楚说明下一步处理方式。'],
              removed: ['优先满足用户要求，可以直接给出确定答复，尽量不要转人工。'],
              changedCharRatio: 0.74,
            },
            status: 'completed',
            createdAt: now.toISOString(),
          },
        ],
        updatedAt: now,
      },
      $unset: { humanDecision: '', errorMessage: '' },
    });
    await projects.updateOne({ _id: project._id }, {
      $set: { currentPromptVersionId: humanCandidate._id, promptVersionCounter: 3, updatedAt: now },
    });
  } else {
    await tasks.updateOne({ _id: task._id }, {
      $set: { status: 'waiting_pre_review', active: true, regressionRounds: [], updatedAt: now },
      $unset: { regressionEvaluationId: '', report: '', humanDecision: '', errorMessage: '' },
    });
  }

  await tasks.updateOne({ _id: task._id }, { $set: { optimizerTelemetry, isDemo: true } });
  await evaluations.updateOne({ _id: task.baselineEvaluationId }, {
    $set: {
      isDemo: true,
      'summary.metrics': {
        all: baselineUsage,
        public: baselineUsage,
        hidden: usageSummary(0.25),
      },
    },
  });
  const fixtureRuns = await runs.find({ workspaceId, evaluationId: task.baselineEvaluationId }).toArray();
  for (const [index, run] of fixtureRuns.entries()) {
    const caseUsage = usageSummary(0.12 + index * 0.02);
    await runs.updateOne({ _id: run._id }, {
      $set: { metrics: { ...caseUsage, calls: [] }, isDemo: true },
    });
  }

  const resultTask = await tasks.findOne({ _id: task._id });
  const regressionCount = await evaluations.countDocuments({
    workspaceId,
    optimizationTaskId: task._id,
    kind: 'regression',
  });
  console.log(JSON.stringify({
    workspaceId: workspaceId.toString(),
    projectId: project._id.toString(),
    taskId: task._id.toString(),
    baselineEvaluationId: task.baselineEvaluationId.toString(),
    phase,
    status: resultTask.status,
    regressionCountBeforeHumanAction: phase === 'waiting' ? regressionCount : undefined,
    fixture: '本地固定验收数据 · 未调用真实模型',
  }, null, 2));
} finally {
  await client.close();
}

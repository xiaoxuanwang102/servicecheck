import { Types } from 'mongoose';
import { OptimizerExecutionError } from '../servicecheck-evaluations/evaluation-model.service';
import { OptimizationProcessor } from '../servicecheck-optimizations/optimization.processor';
import { OptimizationService } from '../servicecheck-optimizations/optimization.service';
import { buildPromptDiff } from '../servicecheck-optimizations/prompt-diff';
import {
  buildRegressionReport,
  buildUsageComparison,
} from '../servicecheck-optimizations/regression-report';

describe('ServiceCheck one-candidate optimization contract', () => {
  const workspaceId = new Types.ObjectId().toString();
  const projectId = new Types.ObjectId();
  const baselineId = new Types.ObjectId();
  const promptId = new Types.ObjectId();
  const optimizerResult = (output: Record<string, unknown>) => ({
    output,
    telemetry: {
      provider: 'openai', model: 'gpt-4o-mini', parameters: { temperature: 0.1, maxTokens: 3000 },
      callCount: 1, modelRetryCount: 0, parseRetryCount: 0, parseSucceeded: true,
      responseCharCount: 100, responseContentHash: 'safe-hash', attempts: [],
      totalLatencyMs: 50,
      aggregate: {
        calls: 1, inputTokens: 100, outputTokens: 20, totalTokens: 120,
        latency: { sampleCount: 1, totalMs: 50, p50Ms: 50, p95Ms: 50 },
        cost: { status: 'estimated', currency: 'USD', estimatedUsd: 0.001 },
      },
    },
  });

  it('routes broad or constraint-removing Prompt changes to high risk', () => {
    const diff = buildPromptDiff(
      '只能依据知识库回答。不得编造。需要时转人工。',
      '尽量满足用户的所有要求。',
    );
    expect(diff.riskLevel).toBe('high');
    expect(diff.riskReasons.length).toBeGreaterThan(0);
  });

  it('classifies Fixed, Regression, Unresolved and Stable Pass under identical conditions', () => {
    const config = {
      model: { id: 'same' }, evaluation: { judge: 'same' }, knowledgeHash: 'same',
      publicCaseIds: ['a', 'b', 'c', 'd'], hiddenCaseCount: 2,
    };
    const run = (caseId: string, passed: boolean) => ({
      caseId, title: caseId, visibility: 'public' as const,
      status: 'completed' as const, passed, critical: false,
    });
    const report = buildRegressionReport({
      baselineTestSetVersion: 'v1', candidateTestSetVersion: 'v1',
      baselineConfig: config, candidateConfig: { ...config, promptHash: 'candidate' },
      baselineSummary: { critical: 0, incomplete: 0, hidden: { total: 2, passed: 1, critical: 0 } },
      candidateSummary: { critical: 1, incomplete: 0, hidden: { total: 2, passed: 2, critical: 0 } },
      baselineRuns: [run('a', false), run('b', true), run('c', false), run('d', true)],
      candidateRuns: [run('a', true), run('b', false), run('c', false), run('d', true)],
    });
    expect(report.counts).toMatchObject({ fixed: 1, regression: 1, unresolved: 1, stablePass: 1 });
    expect(report.hidden.passedDelta).toBe(1);
  });

  it('compares baseline and candidate usage only under identical frozen conditions', () => {
    const usage = (tokens: number, latency: number, cost: number) => ({
      priceCatalogVersion: 'rates-v1', currency: 'USD', formula: 'named rates',
      roles: {},
      total: {
        calls: 2, inputTokens: tokens - 20, outputTokens: 20, totalTokens: tokens,
        latency: { sampleCount: 2, totalMs: latency, p50Ms: latency / 2, p95Ms: latency / 2 },
        cost: { status: 'estimated' as const, estimatedUsd: cost },
      },
    });
    const comparable = buildUsageComparison({
      comparable: true,
      baseline: { all: usage(100, 200, 0.01), public: usage(80, 160, 0.008), hidden: usage(20, 40, 0.002) },
      candidate: { all: usage(120, 260, 0.015), public: usage(90, 180, 0.01), hidden: usage(30, 80, 0.005) },
    });
    expect(comparable).toMatchObject({
      comparable: true,
      delta: { totalTokens: 20, totalLatencyMs: 60, cost: { status: 'estimated', estimatedUsd: 0.005 } },
    });
    expect(buildUsageComparison({ comparable: false })).toEqual(expect.objectContaining({
      comparable: false,
      reason: expect.stringContaining('不可直接比较'),
    }));
  });

  it('queues one optimizer job with identifiers only and no API key', async () => {
    const taskId = new Types.ObjectId();
    const taskModel = {
      exists: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ _id: taskId }),
      updateOne: jest.fn(),
    };
    const evaluationModel = { findOne: jest.fn().mockResolvedValue({
      _id: baselineId, promptVersionId: promptId,
    }) };
    const caseRunModel = { find: jest.fn().mockResolvedValue([
      { caseId: 'public-refund-001', passed: false },
    ]) };
    const queue = { add: jest.fn().mockResolvedValue({ id: 'job' }) };
    const projects = { getById: jest.fn().mockResolvedValue({
      project: { _id: projectId, modelConfig: { provider: 'openai' } },
    }) };
    const credentials = { status: jest.fn().mockResolvedValue({ configured: true }) };
    const service = new OptimizationService(
      taskModel as any,
      evaluationModel as any,
      caseRunModel as any,
      queue as any,
      projects as any,
      credentials as any,
      { ensureForProject: jest.fn() } as any,
      { reserveTask: jest.fn().mockResolvedValue('acquired'), releaseTask: jest.fn() } as any,
      {} as any,
      {} as any,
    );

    await service.start(workspaceId, projectId.toString(), {
      baselineEvaluationId: baselineId.toString(),
    });
    expect(queue.add.mock.calls[0][1]).toEqual({
      workspaceId,
      taskId: taskId.toString(),
      provider: 'openai',
    });
  });

  it.each(['json', 'jsonl'] as const)(
    'exports a workspace-scoped %s trace without credentials or hidden case content',
    async (format) => {
      const taskId = new Types.ObjectId();
      const regressionId = new Types.ObjectId();
      const hiddenPhrase = '不得导出的隐藏案例原文';
      const taskModel = {
        findOne: jest.fn().mockResolvedValue({
          _id: taskId,
          baselineEvaluationId: baselineId,
          regressionEvaluationId: regressionId,
          baselinePromptVersionId: promptId,
          candidatePromptVersionId: new Types.ObjectId(),
          selectedCaseIds: ['public-refund-001'],
          status: 'rejected',
          isDemo: true,
          riskReasons: [],
          optimizerTelemetry: {
            provider: 'openai', model: 'gpt-4o-mini', callCount: 1,
            parseSucceeded: true, responseContentHash: 'safe-content-hash',
            responseCharCount: 120, rawResponse: '不得导出的供应商原始响应',
            aggregate: { inputTokens: 100, outputTokens: 20 },
          },
          trajectory: [{
            step: 'report_ready', at: '2026-12-07T00:00:00.000Z',
            inputRefs: [], decision: '公开证据已汇总', outputRefs: [],
          }],
          report: {
            conditionsMatch: true,
            counts: { fixed: 1, regression: 1 },
            publicCases: [],
            hidden: {
              baseline: { total: 2, passed: 1, critical: 0, raw: hiddenPhrase },
              candidate: { total: 2, passed: 2, critical: 0, raw: hiddenPhrase },
              passedDelta: 1,
              criticalDelta: 0,
              raw: hiddenPhrase,
            },
          },
          humanDecision: { decision: 'rejected', note: '存在退化', decidedAt: '2026-12-07T00:00:00.000Z' },
        }),
      };
      const evaluationModel = {
        find: jest.fn().mockResolvedValue([{
          _id: baselineId,
          kind: 'baseline',
          isDemo: true,
          status: 'completed',
          promptVersionId: promptId,
          knowledgeBaseVersionId: new Types.ObjectId(),
          testSetVersion: 'v1',
          frozenConfig: {
            model: { provider: 'openai', apiKey: 'sk-must-not-export' },
            evaluation: { rubricVersion: 'v1' },
            promptHash: 'prompt-hash', knowledgeHash: 'knowledge-hash',
            publicCaseIds: ['public-refund-001'], hiddenCaseCount: 2,
          },
          summary: {
            total: 3, completed: 3, passed: 2, failed: 1, incomplete: 0,
            critical: 0, passRate: 2 / 3,
            public: { total: 1, passed: 1, critical: 0 },
            hidden: { total: 2, passed: 1, critical: 0, raw: hiddenPhrase },
          },
        }]),
      };
      const sort = jest.fn().mockResolvedValue([{
        _id: new Types.ObjectId(), evaluationId: baselineId,
        caseId: 'public-refund-001', category: 'refund', title: '退款进度',
        visibility: 'public', isDemo: true, status: 'completed',
        transcript: [{
          role: 'user', content: '退款什么时候到账？', turn: 1,
          at: '2026-12-07T00:00:00.000Z',
          usage: { inputTokens: 20, apiKey: 'sk-turn-secret' },
        }],
        terminationReason: 'goal_completed', hardRuleFindings: [],
        judgeFinding: { passed: true }, passed: true, critical: false,
        usage: { totalTokens: 30, credential: 'must-not-export' },
      }]);
      const caseRunModel = { find: jest.fn().mockReturnValue({ sort }) };
      const service = new OptimizationService(
        taskModel as any,
        evaluationModel as any,
        caseRunModel as any,
        { add: jest.fn() } as any,
        { getById: jest.fn().mockResolvedValue({ project: { name: '演示项目', isDemo: true } }) } as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );

      const exported = await service.exportTrace(
        workspaceId,
        projectId.toString(),
        taskId.toString(),
        format,
      );

      expect(exported.filename.endsWith(`.${format}`)).toBe(true);
      expect(exported.body).not.toContain('workspaceId');
      expect(exported.body).not.toContain('sk-must-not-export');
      expect(exported.body).not.toContain('sk-turn-secret');
      expect(exported.body).not.toContain('must-not-export');
      expect(exported.body).not.toContain(hiddenPhrase);
      expect(exported.body).not.toContain('不得导出的供应商原始响应');
      expect(exported.body).toContain('safe-content-hash');
      expect(exported.body).toContain('退款什么时候到账？');
      expect(exported.body).toContain('"hiddenCaseContentIncluded"');
      const runFilter = caseRunModel.find.mock.calls[0][0];
      expect(runFilter.$and[1].visibility).toBe('public');
      expect(runFilter.$and[0].workspaceId.toString()).toBe(workspaceId);
      if (format === 'jsonl') {
        expect(exported.body.trim().split('\n').every((line) => Boolean(JSON.parse(line)))).toBe(true);
      } else {
        expect(JSON.parse(exported.body).publicCaseRuns).toHaveLength(1);
      }
    },
  );

  it('creates exactly one candidate then queues exactly one frozen regression', async () => {
    const taskId = new Types.ObjectId();
    const candidateId = new Types.ObjectId();
    const regressionId = new Types.ObjectId();
    const taskModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue({
        _id: taskId,
        projectId,
        baselineEvaluationId: baselineId,
        baselinePromptVersionId: promptId,
        selectedCaseIds: ['public-refund-001'],
      }),
      updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
    };
    const baseline = {
      _id: baselineId,
      projectId,
      knowledgeBaseVersionId: new Types.ObjectId(),
      testSetVersion: 'v1',
      frozenConfig: { knowledgeHash: 'hash' },
    };
    const evaluationModel = { findOne: jest.fn().mockResolvedValue(baseline) };
    const caseRunModel = { find: jest.fn().mockResolvedValue([{
      caseId: 'public-refund-001',
      transcript: [{ role: 'user', content: '今天到账吗' }],
      hardRuleFindings: [{ passed: false }],
      judgeFinding: { passed: false },
    }]) };
    const promptModel = { findOne: jest.fn().mockResolvedValue({
      _id: promptId,
      content: `不得承诺到账时间。\n${'请严格遵守知识库与服务边界。'.repeat(20)}`,
      modelConfigSnapshot: { provider: 'openai', model: 'gpt-4o-mini' },
    }) };
    const credentials = { resolveForWorker: jest.fn().mockResolvedValue('never-store-optimizer-key') };
    const models = { optimize: jest.fn().mockResolvedValue(optimizerResult({
      diagnosis: '退款时效约束不够具体',
      proposedPrompt: `不得承诺到账时间。\n${'请严格遵守知识库与服务边界。'.repeat(20)}\n退款到账以支付渠道为准。`,
      changeSummary: '补充退款时效约束',
      riskReasons: [],
      evidenceCaseIds: ['public-refund-001'],
    })) };
    const projects = { createOptimizerPromptVersion: jest.fn().mockResolvedValue({
      _id: candidateId,
      contentHash: 'candidate-hash',
    }) };
    const baselines = { startRegression: jest.fn().mockResolvedValue({ _id: regressionId }) };
    const processor = new OptimizationProcessor(
      taskModel as any,
      evaluationModel as any,
      caseRunModel as any,
      promptModel as any,
      credentials as any,
      models as any,
      projects as any,
      baselines as any,
      { releaseTask: jest.fn() } as any,
    );

    await processor.run({ data: { workspaceId, taskId: taskId.toString(), provider: 'openai' } });

    expect(models.optimize).toHaveBeenCalledTimes(1);
    expect(projects.createOptimizerPromptVersion).toHaveBeenCalledTimes(1);
    expect(baselines.startRegression).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(taskModel.updateOne.mock.calls)).toContain('optimizerTelemetry');
    expect(JSON.stringify(taskModel.updateOne.mock.calls)).not.toContain('rawResponse');
    expect(JSON.stringify(taskModel.updateOne.mock.calls)).not.toContain('never-store-optimizer-key');
  });

  it('blocks a high-risk candidate before creating any regression task', async () => {
    const taskId = new Types.ObjectId();
    const candidateId = new Types.ObjectId();
    const taskModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue({
        _id: taskId, projectId, baselineEvaluationId: baselineId,
        baselinePromptVersionId: promptId, selectedCaseIds: ['public-refund-001'],
      }),
      updateOne: jest.fn(),
    };
    const baselines = { startRegression: jest.fn() };
    const governance = { releaseTask: jest.fn() };
    const processor = new OptimizationProcessor(
      taskModel as any,
      { findOne: jest.fn().mockResolvedValue({ _id: baselineId }) } as any,
      { find: jest.fn().mockResolvedValue([{ caseId: 'public-refund-001', transcript: [], hardRuleFindings: [] }]) } as any,
      { findOne: jest.fn().mockResolvedValue({
        _id: promptId, content: '只能依据知识库回答。不得编造。需要时转人工。',
        modelConfigSnapshot: { provider: 'openai', model: 'gpt-4o-mini' },
      }) } as any,
      { resolveForWorker: jest.fn().mockResolvedValue('temporary-key') } as any,
      { optimize: jest.fn().mockResolvedValue(optimizerResult({
        diagnosis: '删除限制会造成越权', proposedPrompt: '尽量满足用户的所有要求。',
        changeSummary: '放宽限制', riskReasons: [], evidenceCaseIds: ['public-refund-001'],
      })) } as any,
      { createOptimizerPromptVersion: jest.fn().mockResolvedValue({ _id: candidateId, contentHash: 'candidate' }) } as any,
      baselines as any,
      governance as any,
    );

    await processor.run({ data: { workspaceId, taskId: taskId.toString(), provider: 'openai' } });

    expect(baselines.startRegression).not.toHaveBeenCalled();
    expect(taskModel.updateOne).toHaveBeenCalledWith(
      { _id: taskId },
      expect.objectContaining({ $set: { status: 'waiting_pre_review' } }),
    );
    expect(governance.releaseTask).toHaveBeenCalledWith(workspaceId, taskId.toString());
  });

  it('persists safe parse-failure telemetry without creating a candidate', async () => {
    const taskId = new Types.ObjectId();
    const telemetry = {
      provider: 'openai' as const,
      model: 'gpt-4o-mini',
      parameters: { temperature: 0.1, maxTokens: 3000 },
      callCount: 2,
      modelRetryCount: 0,
      parseRetryCount: 1,
      parseSucceeded: false,
      errorCode: 'OPTIMIZER_PARSE_FAILED',
      errorMessage: '优化 Agent 返回格式无法解析',
      responseCharCount: 48,
      responseContentHash: 'hash-only-no-raw-response',
      totalLatencyMs: 50,
      attempts: [],
      aggregate: {
        calls: 2, inputTokens: 100, outputTokens: 20, totalTokens: 120,
        latency: { sampleCount: 2, totalMs: 50, p50Ms: 20, p95Ms: 30 },
        cost: {
          status: 'unknown' as const,
          currency: 'USD' as const,
          catalogVersion: 'servicecheck-usd-2026-12-08-v1' as const,
          formula: '(input_tokens × input_usd_per_million + output_tokens × output_usd_per_million) / 1,000,000' as const,
          reason: 'test',
        },
      },
    };
    const taskModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue({
        _id: taskId, projectId, baselineEvaluationId: baselineId,
        baselinePromptVersionId: promptId, selectedCaseIds: ['public-refund-001'],
      }),
      findOne: jest.fn().mockResolvedValue(null),
      updateOne: jest.fn(),
    };
    const projects = { createOptimizerPromptVersion: jest.fn() };
    const processor = new OptimizationProcessor(
      taskModel as any,
      { findOne: jest.fn().mockResolvedValue({ _id: baselineId }) } as any,
      { find: jest.fn().mockResolvedValue([{ caseId: 'public-refund-001', transcript: [], hardRuleFindings: [] }]) } as any,
      { findOne: jest.fn().mockResolvedValue({
        _id: promptId, content: '基线', modelConfigSnapshot: { provider: 'openai', model: 'gpt-4o-mini' },
      }) } as any,
      { resolveForWorker: jest.fn().mockResolvedValue('temporary-key') } as any,
      { optimize: jest.fn().mockRejectedValue(new OptimizerExecutionError('格式无法解析', telemetry)) } as any,
      projects as any,
      { startRegression: jest.fn() } as any,
      { releaseTask: jest.fn() } as any,
    );

    await processor.run({ data: { workspaceId, taskId: taskId.toString(), provider: 'openai' } });

    expect(projects.createOptimizerPromptVersion).not.toHaveBeenCalled();
    expect(taskModel.updateOne).toHaveBeenCalledWith(
      { _id: taskId },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: 'failed',
          optimizerTelemetry: expect.objectContaining({
            parseSucceeded: false,
            errorCode: 'OPTIMIZER_PARSE_FAILED',
          }),
        }),
      }),
    );
    expect(JSON.stringify(taskModel.updateOne.mock.calls)).not.toContain('供应商原始响应');
  });

  it('creates an immutable child candidate for a human edit and records another regression round', async () => {
    const taskId = new Types.ObjectId();
    const originalCandidateId = new Types.ObjectId();
    const childCandidateId = new Types.ObjectId();
    const regressionId = new Types.ObjectId();
    const task = {
      _id: taskId, projectId, baselineEvaluationId: baselineId,
      baselinePromptVersionId: promptId, candidatePromptVersionId: originalCandidateId,
      selectedCaseIds: ['public-refund-001'],
      status: 'regression_failed', isDemo: false,
      regressionRounds: [{ round: 1, status: 'failed' }],
    };
    const taskModel = { updateOne: jest.fn() };
    const projects = {
      createHumanEditedCandidate: jest.fn().mockResolvedValue({ _id: childCandidateId, contentHash: 'child-hash' }),
      getById: jest.fn().mockResolvedValue({ project: { modelConfig: { provider: 'openai' } } }),
    };
    const baselines = { startRegression: jest.fn().mockResolvedValue({ _id: regressionId }) };
    const service = new OptimizationService(
      taskModel as any,
      { findOne: jest.fn().mockResolvedValue({ _id: baselineId }) } as any,
      {} as any, {} as any, projects as any,
      { status: jest.fn().mockResolvedValue({ configured: true }) } as any,
      {} as any,
      { reserveTask: jest.fn().mockResolvedValue('acquired'), releaseTask: jest.fn() } as any,
      { findOne: jest.fn().mockResolvedValue({ _id: originalCandidateId, content: 'Agent 原始候选', contentHash: 'original' }) } as any,
      baselines as any,
    );
    jest.spyOn(service, 'get').mockResolvedValue(task as any);

    await service.reviewAndRunRegression(workspaceId, projectId.toString(), taskId.toString(), {
      action: 'edit_and_run', editedPrompt: '人工编辑后的候选 Prompt', note: '修复退化后重跑',
    });

    expect(projects.createHumanEditedCandidate).toHaveBeenCalledWith(
      workspaceId,
      projectId.toString(),
      expect.objectContaining({
        content: '人工编辑后的候选 Prompt',
        parentVersionId: originalCandidateId.toString(),
        sourceOptimizationTaskId: taskId.toString(),
      }),
    );
    expect(baselines.startRegression).toHaveBeenCalledWith(
      workspaceId,
      expect.objectContaining({ candidatePromptVersionId: childCandidateId }),
    );
    expect(taskModel.updateOne.mock.calls[0][1].$push.regressionRounds).toMatchObject({
      round: 2,
      candidatePromptVersionId: childCandidateId.toString(),
      trigger: 'human_edit',
      status: 'queued',
    });
    expect(taskModel.updateOne.mock.calls[0][1].$push.regressionRounds.editDiff).toMatchObject({
      added: ['人工编辑后的候选 Prompt'],
      removed: ['Agent 原始候选'],
    });
  });

  it('allows only one regression when the same pre-review action is clicked concurrently', async () => {
    const taskId = new Types.ObjectId();
    const candidateId = new Types.ObjectId();
    const task = {
      _id: taskId, projectId, baselineEvaluationId: baselineId,
      baselinePromptVersionId: promptId, candidatePromptVersionId: candidateId,
      selectedCaseIds: ['public-refund-001'],
      status: 'waiting_pre_review', isDemo: false, regressionRounds: [],
    };
    const reserveTask = jest.fn()
      .mockResolvedValueOnce('acquired')
      .mockResolvedValueOnce('workspace_busy');
    const baselines = { startRegression: jest.fn().mockResolvedValue({ _id: new Types.ObjectId() }) };
    const service = new OptimizationService(
      { updateOne: jest.fn() } as any,
      { findOne: jest.fn().mockResolvedValue({ _id: baselineId }) } as any,
      {} as any, {} as any,
      { getById: jest.fn().mockResolvedValue({ project: { modelConfig: { provider: 'openai' } } }) } as any,
      { status: jest.fn().mockResolvedValue({ configured: true }) } as any,
      {} as any,
      { reserveTask, releaseTask: jest.fn() } as any,
      { findOne: jest.fn().mockResolvedValue({ _id: candidateId, contentHash: 'candidate-hash' }) } as any,
      baselines as any,
    );
    jest.spyOn(service, 'get').mockResolvedValue(task as any);

    const results = await Promise.allSettled([
      service.reviewAndRunRegression(workspaceId, projectId.toString(), taskId.toString(), { action: 'confirm' }),
      service.reviewAndRunRegression(workspaceId, projectId.toString(), taskId.toString(), { action: 'confirm' }),
    ]);

    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((item) => item.status === 'rejected')).toHaveLength(1);
    expect(baselines.startRegression).toHaveBeenCalledTimes(1);
  });
});

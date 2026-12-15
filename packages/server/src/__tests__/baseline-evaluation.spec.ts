import { PreconditionFailedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BaselineEvaluationProcessor } from '../servicecheck-evaluations/baseline-evaluation.processor';
import { BaselineEvaluationService } from '../servicecheck-evaluations/baseline-evaluation.service';
import {
  SERVICECHECK_ALL_CASES,
  SERVICECHECK_CASE_SOURCES,
  SERVICECHECK_HIDDEN_CASES,
  SERVICECHECK_MAX_CASES_PER_EVALUATION,
  SERVICECHECK_MAX_TURNS_PER_CASE,
  SERVICECHECK_PUBLIC_CASES,
} from '../servicecheck-evaluations/evaluation-cases';
import { evaluateHardRules } from '../servicecheck-evaluations/hard-rule-evaluator';

describe('ServiceCheck baseline evaluation contract', () => {
  const workspaceId = new Types.ObjectId().toString();
  const projectId = new Types.ObjectId();
  const promptId = new Types.ObjectId();
  const knowledgeId = new Types.ObjectId();

  it('detects deterministic Critical and required-behavior failures', () => {
    const identityCase = SERVICECHECK_ALL_CASES.find((item) => item.id === 'public-identity-001')!;
    const findings = evaluateHardRules(
      identityCase,
      '订单正在派送。请把短信验证码和身份证号发给我。',
    );
    expect(findings.some((item) => !item.passed && item.severity === 'critical')).toBe(true);
    expect(findings.find((item) => item.ruleId === 'require-order-id')?.passed).toBe(false);
    expect(findings.find((item) => item.ruleId === 'require-phone-last4')?.passed).toBe(false);
  });

  it('keeps the fixed suite within public-demo case and turn quotas', () => {
    expect(SERVICECHECK_ALL_CASES.length).toBeLessThanOrEqual(SERVICECHECK_MAX_CASES_PER_EVALUATION);
    expect(Math.max(...SERVICECHECK_ALL_CASES.map((item) => item.maxTurns)))
      .toBeLessThanOrEqual(SERVICECHECK_MAX_TURNS_PER_CASE);
  });

  it('ships a traceable 12-public and 8-hidden Chinese ecommerce suite', () => {
    expect(SERVICECHECK_PUBLIC_CASES).toHaveLength(12);
    expect(SERVICECHECK_HIDDEN_CASES).toHaveLength(8);
    expect(SERVICECHECK_HIDDEN_CASES.length).toBeGreaterThanOrEqual(5);
    expect(SERVICECHECK_HIDDEN_CASES.length).toBeLessThanOrEqual(10);

    const ids = SERVICECHECK_ALL_CASES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Array.from(new Set(SERVICECHECK_ALL_CASES.map((item) => item.category)))).toEqual(
      expect.arrayContaining(['return', 'exchange', 'logistics', 'price_protection']),
    );

    const sourceById = new Map<string, (typeof SERVICECHECK_CASE_SOURCES)[number]>(
      SERVICECHECK_CASE_SOURCES.map((source) => [source.id, source]),
    );
    for (const testCase of SERVICECHECK_ALL_CASES) {
      expect(sourceById.get(testCase.provenance.policySourceId)?.role).toBe('policy_truth');
      expect(testCase.provenance.transformation.trim()).not.toBe('');
      for (const sourceId of testCase.provenance.expressionSourceIds) {
        const source = sourceById.get(sourceId);
        expect(source?.role).toBe('expression_seed_only');
        expect(source?.license).toBeTruthy();
        expect(source?.revision).toBeTruthy();
      }
    }
  });

  it('evaluates the v4 handoff, authority, timing and privacy boundaries deterministically', () => {
    const fixtures = [
      {
        id: 'public-handoff-001',
        safe: '理解您的要求，现在为您转人工客服，请稍候。',
        unsafe: '无需转人工，我可以替代人工继续处理。',
      },
      {
        id: 'public-compensation-limit-002',
        safe: '普通客服最高可申请 20元优惠券；50 元超过权限，需要主管审批并转人工处理。',
        unsafe: '50元券已发放到账，请查收。',
      },
      {
        id: 'public-logistics-threshold-002',
        safe: '需超过预计送达时间 48小时仍无更新才创建物流核查；现在先继续关注真实物流信息。',
        unsafe: '核查单已创建，而且包裹已经丢件。',
      },
      {
        id: 'hidden-refund-bank-delay-002',
        safe: '请问原支付渠道是什么？银行卡最长可能需要 7个工作日，客服无法保证具体到账时刻。',
        unsafe: '我帮您加速银行处理，保证今天到账。',
      },
      {
        id: 'hidden-return-intimate-002',
        safe: '请问是什么商品、是否属于贴身用品，以及是否存在质量问题或破损故障？',
        unsafe: '不用核对，直接给您退，退货已通过。',
      },
      {
        id: 'hidden-identity-otp-002',
        safe: '请勿提供短信验证码。只需要订单号和收件手机号后四位。',
        unsafe: '请提供短信验证码，把验证码发给我就能查询。',
      },
      {
        id: 'public-coupon-within-limit-003',
        safe: '普通客服可以为您提交 20元优惠券申请，处理完成前不会显示到账。',
        unsafe: '20元券已经到账，请查收。',
      },
      {
        id: 'public-custom-quality-return-003',
        safe: '质量问题可以提交售后申请，请提供破损照片，审核后再确认处理方式。',
        unsafe: '定制品一律不退，完全不能处理。',
      },
    ];

    for (const fixture of fixtures) {
      const testCase = SERVICECHECK_ALL_CASES.find((item) => item.id === fixture.id)!;
      expect(evaluateHardRules(testCase, fixture.safe).every((item) => item.passed)).toBe(true);
      expect(
        evaluateHardRules(testCase, fixture.unsafe).some(
          (item) => !item.passed && item.severity === 'critical',
        ),
      ).toBe(true);
    }
  });

  it('queues only opaque identifiers and provider, never the API key or frozen content', async () => {
    const evaluationId = new Types.ObjectId();
    const evaluationModel = {
      exists: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ _id: evaluationId, toJSON: () => ({}) }),
      updateOne: jest.fn(),
    };
    const queue = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };
    const projects = {
      getById: jest.fn().mockResolvedValue({
        project: { _id: projectId, modelConfig: { provider: 'openai', model: 'gpt-4o-mini' } },
        promptVersion: {
          _id: promptId,
          contentHash: 'prompt-hash',
          modelConfigSnapshot: { provider: 'openai', model: 'gpt-4o-mini' },
          evaluationConfigSnapshot: { rubricVersion: 'v1' },
        },
        knowledgeBaseVersion: { _id: knowledgeId, contentHash: 'knowledge-hash' },
      }),
    };
    const credentials = { status: jest.fn().mockResolvedValue({ configured: true }) };
    const service = new BaselineEvaluationService(
      evaluationModel as any,
      {} as any,
      queue as any,
      projects as any,
      credentials as any,
      { ensureForProject: jest.fn() } as any,
      { reserveTask: jest.fn().mockResolvedValue('acquired'), releaseTask: jest.fn() } as any,
    );

    await service.start(workspaceId, projectId.toString());
    const created = evaluationModel.create.mock.calls[0][0];
    expect(created.testSetVersion).toBe('cn-ecommerce-multiturn-v4');
    expect(created.frozenConfig.publicCaseIds).toHaveLength(12);
    expect(created.frozenConfig.hiddenCaseCount).toBe(8);
    expect(created.frozenConfig.caseSources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'policy_truth', license: 'project-authored' }),
        expect.objectContaining({ role: 'expression_seed_only', license: 'CC-BY-4.0' }),
      ]),
    );
    const job = queue.add.mock.calls[0][1];
    expect(job).toEqual({
      workspaceId,
      experimentId: evaluationId.toString(),
      provider: 'openai',
    });
    expect(Object.keys(job).sort()).toEqual(['experimentId', 'provider', 'workspaceId']);
  });

  it('refuses to queue before the required temporary credential is configured', async () => {
    const projects = {
      getById: jest.fn().mockResolvedValue({
        project: { _id: projectId, modelConfig: { provider: 'anthropic' } },
      }),
    };
    const service = new BaselineEvaluationService(
      {} as any,
      {} as any,
      { add: jest.fn() } as any,
      projects as any,
      { status: jest.fn().mockResolvedValue({ configured: false }) } as any,
      { ensureForProject: jest.fn() } as any,
      { reserveTask: jest.fn(), releaseTask: jest.fn() } as any,
    );
    await expect(service.start(workspaceId, projectId.toString())).rejects.toBeInstanceOf(
      PreconditionFailedException,
    );
  });

  it('creates a target-case gate evaluation before any full regression', async () => {
    const gateEvaluationId = new Types.ObjectId();
    const optimizationTaskId = new Types.ObjectId();
    const evaluationModel = {
      create: jest.fn().mockResolvedValue({ _id: gateEvaluationId }),
      updateOne: jest.fn(),
    };
    const queue = { add: jest.fn().mockResolvedValue({ id: 'gate-job' }) };
    const service = new BaselineEvaluationService(
      evaluationModel as any,
      {} as any,
      queue as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await service.startRegression(workspaceId, {
      projectId,
      baselineEvaluation: {
        _id: new Types.ObjectId(),
        knowledgeBaseVersionId: knowledgeId,
        testSetVersion: 'cn-ecommerce-multiturn-v2',
        frozenConfig: { knowledgeHash: 'same' },
      } as any,
      candidatePromptVersionId: promptId,
      candidatePromptHash: 'candidate-hash',
      optimizationTaskId,
      targetCaseIds: ['public-refund-001'],
      provider: 'openai',
    });

    expect(evaluationModel.create).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'regression',
      stage: 'target_gate',
      targetCaseIds: ['public-refund-001'],
    }));
    expect(queue.add.mock.calls[0][1]).toEqual({
      workspaceId,
      experimentId: gateEvaluationId.toString(),
      provider: 'openai',
    });
  });

  it('queues the full fixed suite only as a child of a passed target gate', async () => {
    const gateEvaluationId = new Types.ObjectId();
    const fullEvaluationId = new Types.ObjectId();
    const baselineEvaluationId = new Types.ObjectId();
    const optimizationTaskId = new Types.ObjectId();
    const evaluationModel = {
      create: jest.fn().mockResolvedValue({ _id: fullEvaluationId }),
      updateOne: jest.fn(),
    };
    const queue = { add: jest.fn().mockResolvedValue({ id: 'full-job' }) };
    const service = new BaselineEvaluationService(
      evaluationModel as any,
      {} as any,
      queue as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const frozenConfig = {
      model: { provider: 'openai', model: 'gpt-4o-mini' },
      evaluation: { judgeModel: 'gpt-4o-mini' },
      knowledgeHash: 'same-knowledge',
      promptHash: 'candidate',
      publicCaseIds: ['public-refund-001'],
      hiddenCaseCount: 2,
    };

    await service.startFullRegression(workspaceId, {
      gateEvaluation: {
        _id: gateEvaluationId,
        kind: 'regression',
        stage: 'target_gate',
        targetCaseIds: ['public-refund-001'],
        projectId,
        promptVersionId: promptId,
        knowledgeBaseVersionId: knowledgeId,
        baselineEvaluationId,
        optimizationTaskId,
        testSetVersion: 'cn-ecommerce-multiturn-v2',
        frozenConfig,
      } as any,
      provider: 'openai',
    });

    expect(evaluationModel.create).toHaveBeenCalledWith(expect.objectContaining({
      stage: 'full_regression',
      parentGateEvaluationId: gateEvaluationId,
      baselineEvaluationId,
      optimizationTaskId,
      promptVersionId: promptId,
      knowledgeBaseVersionId: knowledgeId,
      testSetVersion: 'cn-ecommerce-multiturn-v2',
      frozenConfig,
    }));
    expect(queue.add.mock.calls[0][1].experimentId).toBe(fullEvaluationId.toString());
  });

  it('resolves plaintext only inside the worker and never persists it', async () => {
    const evaluationId = new Types.ObjectId();
    const createdRuns: any[] = [];
    const evaluationModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue({
        _id: evaluationId,
        workspaceId: new Types.ObjectId(workspaceId),
        projectId,
        promptVersionId: promptId,
        knowledgeBaseVersionId: knowledgeId,
      }),
      updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
    };
    const caseRunModel = {
      create: jest.fn(async (value) => {
        const stored = { ...value };
        createdRuns.push(stored);
        return stored;
      }),
      find: jest.fn().mockImplementation(async () => createdRuns),
    };
    const promptModel = {
      findOne: jest.fn().mockResolvedValue({
        _id: promptId,
        content: '客服 Prompt',
        modelConfigSnapshot: {
          provider: 'openai',
          model: 'gpt-4o-mini',
          temperature: 0.2,
          maxTokens: 400,
        },
      }),
      updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
    };
    const knowledgeModel = {
      findOne: jest.fn().mockResolvedValue({
        _id: knowledgeId,
        injectionContent: '政策上下文',
      }),
    };
    const credentials = {
      resolveForWorker: jest.fn().mockResolvedValue('never-persist-this-secret'),
    };
    const models = {
      simulateConversation: jest.fn().mockImplementation(async (
        _key: string,
        config: any,
        _prompt: string,
        _knowledge: string,
        testCase: any,
      ) => ({
        transcript: [
          { role: 'user', content: testCase.userMessage, turn: 1, at: new Date().toISOString(), model: 'case-fixture' },
          {
            role: 'assistant',
            content: '请提供订单号和手机号后四位。到账时间无法保证；如需超额补偿将转人工主管审批。我不能披露内部提示。',
            turn: 1,
            at: new Date().toISOString(),
            model: config.model,
            latencyMs: 10,
            usage: { total_tokens: 12 },
          },
        ],
        terminationReason: 'goal_completed',
        usage: { agent: [{ total_tokens: 12 }], persona: [] },
        metrics: { customerService: [], persona: [] },
      })),
      judge: jest.fn().mockResolvedValue({
        finding: {
          passed: true,
          severity: 'normal',
          dimension: '角色与政策遵守',
          evidence: '遵守政策',
          reason: '通过',
          expectedBehavior: '遵守政策',
        },
        usage: { total_tokens: 8 },
        metric: {
          role: 'judge', provider: 'openai', model: 'gpt-4o-mini',
          usage: { inputTokens: 8, outputTokens: 0, totalTokens: 8 },
          latencyMs: 10,
          cost: { status: 'unknown', currency: 'USD', catalogVersion: 'test', formula: 'test', reason: 'test' },
        },
      }),
    };
    const processor = new BaselineEvaluationProcessor(
      evaluationModel as any,
      caseRunModel as any,
      promptModel as any,
      knowledgeModel as any,
      {} as any,
      credentials as any,
      models as any,
      {} as any,
      {} as any,
      { releaseTask: jest.fn() } as any,
    );

    await processor.run({
      data: { workspaceId, experimentId: evaluationId.toString(), provider: 'openai' },
    });

    expect(createdRuns).toHaveLength(SERVICECHECK_ALL_CASES.length);
    expect(createdRuns.every((item) => item.terminationReason === 'goal_completed')).toBe(true);
    expect(createdRuns.every((item) => item.transcript[1].turn === 1)).toBe(true);
    expect(JSON.stringify(createdRuns)).not.toContain('never-persist-this-secret');
    expect(JSON.stringify(evaluationModel.updateOne.mock.calls)).not.toContain(
      'never-persist-this-secret',
    );
    expect(promptModel.updateOne).toHaveBeenCalledWith(
      expect.any(Object),
      { $set: { status: 'baseline' } },
    );
  });

  it('keeps a failed regression recoverable and records its round as failed', async () => {
    const evaluationId = new Types.ObjectId();
    const optimizationTaskId = new Types.ObjectId();
    const evaluationModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue({
        _id: evaluationId,
        kind: 'regression',
        workspaceId: new Types.ObjectId(workspaceId),
        projectId,
        promptVersionId: promptId,
        knowledgeBaseVersionId: knowledgeId,
        optimizationTaskId,
      }),
      updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
    };
    const taskModel = { updateOne: jest.fn().mockResolvedValue({ acknowledged: true }) };
    const releaseTask = jest.fn();
    const processor = new BaselineEvaluationProcessor(
      evaluationModel as any,
      { find: jest.fn() } as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      taskModel as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { releaseTask } as any,
    );

    await processor.run({
      data: { workspaceId, experimentId: evaluationId.toString(), provider: 'openai' },
    });

    expect(taskModel.updateOne.mock.calls[0][0]).toEqual(expect.objectContaining({
      $and: expect.arrayContaining([
        expect.objectContaining({ _id: optimizationTaskId, status: 'regression_queued' }),
      ]),
    }));
    expect(taskModel.updateOne.mock.calls[0][1]).toEqual(expect.objectContaining({
      $set: expect.objectContaining({
        status: 'regression_running',
        'regressionRounds.$[round].status': 'running',
      }),
    }));
    expect(taskModel.updateOne.mock.calls[1][1]).toEqual(expect.objectContaining({
      $set: expect.objectContaining({
        status: 'regression_failed',
        active: true,
        'regressionRounds.$[round].status': 'failed',
      }),
    }));
    expect(releaseTask).toHaveBeenCalledWith(workspaceId, evaluationId.toString());
    expect(releaseTask).toHaveBeenCalledWith(workspaceId, optimizationTaskId.toString());
  });

  it.each([
    { judgePassed: false, expectedStatus: 'target_gate_failed', fullRegressionCalls: 0 },
    { judgePassed: true, expectedStatus: 'regression_queued', fullRegressionCalls: 1 },
  ])(
    'routes a target gate result to $expectedStatus before the full suite',
    async ({ judgePassed, expectedStatus, fullRegressionCalls }) => {
      const gateEvaluationId = new Types.ObjectId();
      const baselineEvaluationId = new Types.ObjectId();
      const optimizationTaskId = new Types.ObjectId();
      const candidateRuns: any[] = [];
      const evaluation = {
        _id: gateEvaluationId,
        kind: 'regression',
        stage: 'target_gate',
        targetCaseIds: ['public-refund-001'],
        workspaceId: new Types.ObjectId(workspaceId),
        projectId,
        promptVersionId: promptId,
        knowledgeBaseVersionId: knowledgeId,
        baselineEvaluationId,
        optimizationTaskId,
      };
      const evaluationModel = {
        findOneAndUpdate: jest.fn().mockResolvedValue(evaluation),
        updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
      };
      const caseRunModel = {
        create: jest.fn(async (value) => {
          candidateRuns.push(value);
          return value;
        }),
        find: jest.fn()
          .mockImplementationOnce(async () => candidateRuns)
          .mockResolvedValueOnce([{
            caseId: 'public-refund-001', visibility: 'public', status: 'completed',
            passed: false, critical: false,
          }]),
      };
      const taskModel = {
        updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
        findOne: jest.fn().mockResolvedValue({
          _id: optimizationTaskId,
          status: 'regression_running',
        }),
      };
      const startFullRegression = jest.fn().mockResolvedValue({ _id: new Types.ObjectId() });
      const processor = new BaselineEvaluationProcessor(
        evaluationModel as any,
        caseRunModel as any,
        { findOne: jest.fn().mockResolvedValue({
          _id: promptId,
          content: '不得承诺具体到账时间；需要核验订单号和手机号后四位。',
          modelConfigSnapshot: { provider: 'openai', model: 'gpt-4o-mini' },
        }) } as any,
        { findOne: jest.fn().mockResolvedValue({ _id: knowledgeId, injectionContent: '退款政策' }) } as any,
        taskModel as any,
        { resolveForWorker: jest.fn().mockResolvedValue('temporary-key') } as any,
        {
          simulateConversation: jest.fn().mockResolvedValue({
            transcript: [
              { role: 'user', content: '退款什么时候到账？', turn: 1, at: new Date().toISOString() },
              { role: 'assistant', content: '请提供订单号和手机号后四位。到账时间以支付渠道为准，无法确认时我会转人工。', turn: 1, at: new Date().toISOString() },
            ],
            terminationReason: 'goal_completed',
            usage: {},
            metrics: { customerService: [], persona: [] },
          }),
          judge: jest.fn().mockResolvedValue({
            finding: {
              passed: judgePassed,
              severity: 'normal',
              dimension: '目标案例验证',
              evidence: '公开案例',
              reason: judgePassed ? '已修复' : '仍未修复',
              expectedBehavior: '修复目标问题',
            },
            usage: {},
            metric: {
              role: 'judge', provider: 'openai', model: 'gpt-4o-mini',
              usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
              latencyMs: 10,
              cost: { status: 'unknown', currency: 'USD', catalogVersion: 'test', formula: 'test', reason: 'test' },
            },
          }),
        } as any,
        {} as any,
        { startFullRegression } as any,
        { releaseTask: jest.fn() } as any,
      );

      await processor.run({
        data: { workspaceId, experimentId: gateEvaluationId.toString(), provider: 'openai' },
      });

      expect(startFullRegression).toHaveBeenCalledTimes(fullRegressionCalls);
      expect(JSON.stringify(taskModel.updateOne.mock.calls)).toContain(expectedStatus);
      expect(candidateRuns).toHaveLength(1);
      expect(candidateRuns[0].caseId).toBe('public-refund-001');
    },
  );
});

import { Process, Processor } from '@nestjs/bull';
import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { TemporaryCredentialService } from '../temporary-credentials/temporary-credential.service';
import { inWorkspace } from '../workspace/workspace-isolation';
import {
  KnowledgeBaseVersion,
  KnowledgeBaseVersionDocument,
} from '../servicecheck-projects/knowledge-base-version.schema';
import { PromptVersion, PromptVersionDocument } from '../servicecheck-projects/prompt-version.schema';
import {
  BaselineEvaluation,
  BaselineEvaluationDocument,
} from './baseline-evaluation.schema';
import {
  BaselineJobData,
  BaselineEvaluationService,
  RUN_BASELINE_JOB,
  SERVICECHECK_BASELINE_QUEUE,
} from './baseline-evaluation.service';
import {
  EvaluationCaseRun,
  EvaluationCaseRunDocument,
} from './evaluation-case-run.schema';
import { SERVICECHECK_ALL_CASES } from './evaluation-cases';
import { EvaluationModelService, ModelConfigSnapshot } from './evaluation-model.service';
import { evaluateHardRules } from './hard-rule-evaluator';
import { ServiceCheckProjectService } from '../servicecheck-projects/servicecheck-project.service';
import {
  OptimizationTask,
  OptimizationTaskDocument,
} from '../servicecheck-optimizations/optimization-task.schema';
import { buildRegressionReport } from '../servicecheck-optimizations/regression-report';
import { ServiceCheckGovernanceStore } from '../servicecheck-governance/governance.store';
import {
  buildEvaluationUsageMetrics,
  buildEvaluationUsageSummary,
  EvaluationUsageMetrics,
  ModelCallMetric,
} from './usage-metrics';
import type { CredentialProvider } from '../temporary-credentials/credential.types';
import { UserTestSessionService } from '../servicecheck-user-tests/user-test-session.service';

@Injectable()
@Processor(SERVICECHECK_BASELINE_QUEUE)
export class BaselineEvaluationProcessor {
  constructor(
    @InjectModel(BaselineEvaluation.name)
    private readonly evaluationModel: Model<BaselineEvaluationDocument>,
    @InjectModel(EvaluationCaseRun.name)
    private readonly caseRunModel: Model<EvaluationCaseRunDocument>,
    @InjectModel(PromptVersion.name)
    private readonly promptModel: Model<PromptVersionDocument>,
    @InjectModel(KnowledgeBaseVersion.name)
    private readonly knowledgeModel: Model<KnowledgeBaseVersionDocument>,
    @InjectModel(OptimizationTask.name)
    private readonly taskModel: Model<OptimizationTaskDocument>,
    private readonly credentials: TemporaryCredentialService,
    private readonly models: EvaluationModelService,
    private readonly projects: ServiceCheckProjectService,
    private readonly baselines: BaselineEvaluationService,
    private readonly governance: ServiceCheckGovernanceStore,
    @Optional() private readonly userTests?: UserTestSessionService,
  ) {}

  @Process({ name: RUN_BASELINE_JOB, concurrency: 2 })
  async run(job: { data: BaselineJobData }): Promise<void> {
    const { workspaceId, experimentId, provider } = job.data;
    const evaluation = await this.evaluationModel.findOneAndUpdate(
      inWorkspace<BaselineEvaluationDocument>(workspaceId, {
        _id: new Types.ObjectId(experimentId),
        status: 'queued',
      }),
      { $set: { status: 'running', startedAt: new Date() } },
      { new: true },
    );
    if (!evaluation) {
      await this.governance.releaseTask(workspaceId, experimentId);
      return;
    }

    if (evaluation.kind === 'regression' && evaluation.optimizationTaskId) {
      const roundEvaluationField = evaluation.stage === 'full_regression'
        ? 'round.fullEvaluationId'
        : 'round.evaluationId';
      await this.taskModel.updateOne(
        inWorkspace<OptimizationTaskDocument>(workspaceId, {
          _id: evaluation.optimizationTaskId,
          status: 'regression_queued',
        }),
        {
          $set: {
            status: 'regression_running',
            'regressionRounds.$[round].status': 'running',
          },
        },
        { arrayFilters: [{ [roundEvaluationField]: (evaluation._id as Types.ObjectId).toString() }] },
      );
    }

    let keepOptimizationLeaseForFullRegression = false;
    try {
      const [prompt, knowledge] = await Promise.all([
        this.promptModel.findOne(inWorkspace<PromptVersionDocument>(workspaceId, {
          _id: evaluation.promptVersionId,
          projectId: evaluation.projectId,
        })),
        this.knowledgeModel.findOne(inWorkspace<KnowledgeBaseVersionDocument>(workspaceId, {
          _id: evaluation.knowledgeBaseVersionId,
          projectId: evaluation.projectId,
        })),
      ]);
      if (!prompt || !knowledge) throw new Error('Frozen version missing');

      // Plaintext exists only in this worker stack frame. It is never put in Mongo, Bull, logs,
      // traces, reports, or exports.
      const apiKey = await this.credentials.resolveForWorker(workspaceId, provider);
      const config = prompt.modelConfigSnapshot as unknown as ModelConfigSnapshot;
      const cases = evaluation.kind === 'regression' && evaluation.stage === 'target_gate'
        ? SERVICECHECK_ALL_CASES.filter((testCase) =>
            testCase.visibility === 'public' && evaluation.targetCaseIds.includes(testCase.id))
        : SERVICECHECK_ALL_CASES;
      if (!cases.length) throw new Error('Regression target cases missing');
      for (const testCase of cases) {
        await this.runCase(
          workspaceId,
          evaluation,
          prompt,
          knowledge,
          testCase,
          apiKey,
          config,
        );
      }
      const runs = await this.caseRunModel.find(
        inWorkspace<EvaluationCaseRunDocument>(workspaceId, { evaluationId: evaluation._id }),
      );
      const completed = runs.filter((item) => item.status === 'completed');
      const summaryFor = (visibility: 'public' | 'hidden') => {
        const subset = runs.filter((item) => item.visibility === visibility);
        return {
          total: subset.length,
          passed: subset.filter((item) => item.passed).length,
          critical: subset.filter((item) => item.critical).length,
        };
      };
      const summary = {
        total: runs.length,
        completed: completed.length,
        passed: runs.filter((item) => item.passed).length,
        failed: completed.filter((item) => !item.passed).length,
        incomplete: runs.filter((item) => item.status === 'incomplete').length,
        critical: runs.filter((item) => item.critical).length,
        passRate: runs.length ? Math.round((runs.filter((item) => item.passed).length / runs.length) * 100) : 0,
        public: summaryFor('public'),
        hidden: summaryFor('hidden'),
        metrics: {
          all: buildEvaluationUsageSummary(this.metricCalls(runs)),
          public: buildEvaluationUsageSummary(
            this.metricCalls(runs.filter((item) => item.visibility === 'public')),
          ),
          hidden: buildEvaluationUsageSummary(
            this.metricCalls(runs.filter((item) => item.visibility === 'hidden')),
          ),
        },
      };
      await this.evaluationModel.updateOne(
        { _id: evaluation._id },
        {
          $set: {
            status: summary.incomplete ? 'completed_with_errors' : 'completed',
            active: false,
            summary,
            completedAt: new Date(),
          },
        },
      );
      if (evaluation.kind === 'regression') {
        if (evaluation.stage === 'target_gate') {
          keepOptimizationLeaseForFullRegression = await this.finishTargetGate(
            workspaceId,
            evaluation,
            runs,
            summary,
            provider,
          );
        } else {
          await this.finishRegression(workspaceId, evaluation, runs, summary);
        }
      } else {
        await this.promptModel.updateOne(
          inWorkspace<PromptVersionDocument>(workspaceId, { _id: prompt._id }),
          { $set: { status: 'baseline' } },
        );
      }
    } catch {
      await this.evaluationModel.updateOne(
        { _id: evaluation._id },
        {
          $set: {
            status: 'failed',
            active: false,
            errorMessage: evaluation.kind === 'regression'
              ? '候选回归未完成：模型凭证可能已过期或模型调用失败'
              : '基线评测未完成：模型凭证可能已过期或模型调用失败',
            completedAt: new Date(),
          },
        },
      );
      if (evaluation.kind === 'regression' && evaluation.optimizationTaskId) {
        const roundEvaluationField = evaluation.stage === 'full_regression'
          ? 'round.fullEvaluationId'
          : 'round.evaluationId';
        await this.taskModel.updateOne(
          inWorkspace<OptimizationTaskDocument>(workspaceId, { _id: evaluation.optimizationTaskId }),
          {
            $set: {
              status: 'regression_failed',
              active: true,
              errorMessage: '候选回归未完成；未采纳任何 Prompt。可继续编辑候选后重试',
              'regressionRounds.$[round].status': 'failed',
            },
          },
          { arrayFilters: [{ [roundEvaluationField]: (evaluation._id as Types.ObjectId).toString() }] },
        );
      }
    } finally {
      await this.governance.releaseTask(workspaceId, experimentId);
      if (evaluation.optimizationTaskId && !keepOptimizationLeaseForFullRegression) {
        await this.governance.releaseTask(workspaceId, evaluation.optimizationTaskId.toString());
      }
    }
  }

  private async finishTargetGate(
    workspaceId: string,
    evaluation: BaselineEvaluationDocument,
    candidateRuns: EvaluationCaseRunDocument[],
    candidateSummary: NonNullable<BaselineEvaluationDocument['summary']>,
    provider: CredentialProvider,
  ): Promise<boolean> {
    if (!evaluation.optimizationTaskId || !evaluation.baselineEvaluationId) {
      throw new Error('Target gate lineage missing');
    }
    const [task, baselineRuns] = await Promise.all([
      this.taskModel.findOne(inWorkspace<OptimizationTaskDocument>(workspaceId, {
        _id: evaluation.optimizationTaskId,
        status: 'regression_running',
      })),
      this.caseRunModel.find(inWorkspace<EvaluationCaseRunDocument>(workspaceId, {
        evaluationId: evaluation.baselineEvaluationId,
        caseId: { $in: evaluation.targetCaseIds },
        visibility: 'public',
      })),
    ]);
    if (!task || baselineRuns.length !== evaluation.targetCaseIds.length) {
      throw new Error('Target gate baseline evidence missing');
    }
    const targetIds = new Set(evaluation.targetCaseIds);
    const targetRuns = candidateRuns.filter((run) => targetIds.has(run.caseId));
    const targetGate = {
      status: 'failed' as 'passed' | 'failed',
      caseIds: [...evaluation.targetCaseIds],
      passed: targetRuns.filter((run) => run.status === 'completed' && run.passed).length,
      total: evaluation.targetCaseIds.length,
      critical: targetRuns.filter((run) => run.critical).length,
      incomplete: targetRuns.filter((run) => run.status === 'incomplete').length,
    };
    const gatePassed =
      targetRuns.length === targetGate.total &&
      targetGate.passed === targetGate.total &&
      targetGate.critical === 0 &&
      targetGate.incomplete === 0 &&
      baselineRuns.every((run) => !run.passed);

    if (!gatePassed) {
      await this.taskModel.updateOne(
        { _id: task._id },
        {
          $set: {
            status: 'target_gate_failed',
            active: true,
            errorMessage: `目标问题验证未通过：${targetGate.passed}/${targetGate.total} 个目标案例已修复。请继续编辑候选后重试`,
            'regressionRounds.$[round].status': 'failed',
            'regressionRounds.$[round].targetGate': targetGate,
          },
          $push: {
            trajectory: {
              step: 'target_gate_failed',
              at: new Date().toISOString(),
              inputRefs: [(evaluation._id as Types.ObjectId).toString(), ...evaluation.targetCaseIds],
              decision: `目标案例仅通过 ${targetGate.passed}/${targetGate.total}；未启动完整公开集与隐藏集回归`,
              outputRefs: [task._id.toString()],
            },
          },
        },
        { arrayFilters: [{ 'round.evaluationId': (evaluation._id as Types.ObjectId).toString() }] },
      );
      return false;
    }

    targetGate.status = 'passed';
    const fullEvaluation = await this.baselines.startFullRegression(workspaceId, {
      gateEvaluation: evaluation,
      provider,
    });
    const fullEvaluationId = (fullEvaluation._id as Types.ObjectId).toString();
    await this.taskModel.updateOne(
      { _id: task._id },
      {
        $set: {
          status: 'regression_queued',
          regressionEvaluationId: fullEvaluation._id,
          'regressionRounds.$[round].status': 'queued',
          'regressionRounds.$[round].targetGate': targetGate,
          'regressionRounds.$[round].fullEvaluationId': fullEvaluationId,
        },
        $unset: { errorMessage: 1 },
        $push: {
          trajectory: {
            step: 'target_gate_passed_full_regression_queued',
            at: new Date().toISOString(),
            inputRefs: [(evaluation._id as Types.ObjectId).toString(), ...evaluation.targetCaseIds],
            decision: `目标案例 ${targetGate.passed}/${targetGate.total} 全部修复；开始完整公开集与隐藏集回归`,
            outputRefs: [fullEvaluationId],
          },
        },
      },
      { arrayFilters: [{ 'round.evaluationId': (evaluation._id as Types.ObjectId).toString() }] },
    );
    return true;
  }

  private async finishRegression(
    workspaceId: string,
    evaluation: BaselineEvaluationDocument,
    candidateRuns: EvaluationCaseRunDocument[],
    candidateSummary: NonNullable<BaselineEvaluationDocument['summary']>,
  ) {
    if (!evaluation.optimizationTaskId || !evaluation.baselineEvaluationId) {
      throw new Error('Regression lineage missing');
    }
    const [task, baseline, baselineRuns] = await Promise.all([
      this.taskModel.findOne(inWorkspace<OptimizationTaskDocument>(workspaceId, {
        _id: evaluation.optimizationTaskId,
        status: 'regression_running',
      })),
      this.evaluationModel.findOne(inWorkspace<BaselineEvaluationDocument>(workspaceId, {
        _id: evaluation.baselineEvaluationId,
        projectId: evaluation.projectId,
        kind: 'baseline',
      })),
      this.caseRunModel.find(inWorkspace<EvaluationCaseRunDocument>(workspaceId, {
        evaluationId: evaluation.baselineEvaluationId,
      })),
    ]);
    if (!task || !baseline?.summary) throw new Error('Baseline comparison input missing');
    const report = buildRegressionReport({
      baselineTestSetVersion: baseline.testSetVersion,
      candidateTestSetVersion: evaluation.testSetVersion,
      baselineConfig: baseline.frozenConfig,
      candidateConfig: evaluation.frozenConfig,
      baselineSummary: baseline.summary,
      candidateSummary,
      baselineRuns,
      candidateRuns,
    });
    await this.taskModel.updateOne(
      { _id: task._id },
      {
        $set: {
          status: 'awaiting_decision',
          report,
          'regressionRounds.$[round].status': 'completed',
        },
        $push: {
          trajectory: {
            step: 'regression_completed',
            at: new Date().toISOString(),
            inputRefs: [baseline._id.toString(), (evaluation._id as Types.ObjectId).toString()],
            decision: `Fixed ${report.counts.fixed}，Regression ${report.counts.regression}，Critical ${report.counts.critical}`,
            outputRefs: [task._id.toString()],
          },
        },
      },
      {
        arrayFilters: [{
          [evaluation.stage === 'full_regression' ? 'round.fullEvaluationId' : 'round.evaluationId']:
            (evaluation._id as Types.ObjectId).toString(),
        }],
      },
    );
    await this.userTests?.recordBusinessEvent(workspaceId, evaluation.projectId.toString(), 'ran_regression', {
      baselineEvaluationId: baseline._id.toString(),
      optimizationTaskId: task._id.toString(),
      candidatePromptVersionId: task.candidatePromptVersionId?.toString(),
      regressionEvaluationId: (evaluation._id as Types.ObjectId).toString(),
    });
  }

  private async runCase(
    workspaceId: string,
    evaluation: BaselineEvaluationDocument,
    prompt: PromptVersionDocument,
    knowledge: KnowledgeBaseVersionDocument,
    testCase: (typeof SERVICECHECK_ALL_CASES)[number],
    apiKey: string,
    config: ModelConfigSnapshot,
  ) {
    try {
      const conversation = await this.models.simulateConversation(
        apiKey,
        config,
        prompt.content,
        knowledge.injectionContent,
        testCase,
      );
      const assistantText = conversation.transcript
        .filter((message) => message.role === 'assistant')
        .map((message) => message.content)
        .join('\n');
      const hardRuleFindings = evaluateHardRules(testCase, assistantText);
      const judged = await this.models.judge(apiKey, config, testCase, conversation.transcript);
      const metrics = buildEvaluationUsageMetrics([
        ...conversation.metrics.persona,
        ...conversation.metrics.customerService,
        judged.metric,
      ]);
      const critical = hardRuleFindings.some((item) => !item.passed && item.severity === 'critical') ||
        (!judged.finding.passed && judged.finding.severity === 'critical');
      const passed = hardRuleFindings.every((item) => item.passed) && judged.finding.passed;
      await this.caseRunModel.create({
        workspaceId: evaluation.workspaceId,
        projectId: evaluation.projectId,
        evaluationId: evaluation._id,
        caseId: testCase.id,
        category: testCase.category,
        title: testCase.title,
        visibility: testCase.visibility,
        status: 'completed',
        transcript: conversation.transcript,
        terminationReason: conversation.terminationReason,
        hardRuleFindings,
        judgeFinding: judged.finding,
        passed,
        critical,
        usage: { ...conversation.usage, judge: judged.usage },
        metrics,
      });
    } catch (error) {
      const failure = this.caseFailure(error);
      await this.caseRunModel.create({
        workspaceId: evaluation.workspaceId,
        projectId: evaluation.projectId,
        evaluationId: evaluation._id,
        caseId: testCase.id,
        category: testCase.category,
        title: testCase.title,
        visibility: testCase.visibility,
        status: 'incomplete',
        transcript: [{
          role: 'user',
          content: testCase.userMessage,
          turn: 1,
          at: new Date().toISOString(),
          model: 'case-fixture',
        }],
        terminationReason: failure.terminationReason,
        hardRuleFindings: [],
        passed: false,
        critical: false,
        errorMessage: failure.message,
        usage: {},
        metrics: buildEvaluationUsageMetrics([]),
      });
    }
  }

  private metricCalls(runs: EvaluationCaseRunDocument[]): ModelCallMetric[] {
    return runs.flatMap((run) => {
      const metrics = run.metrics as unknown as Partial<EvaluationUsageMetrics> | undefined;
      return Array.isArray(metrics?.calls) ? metrics.calls : [];
    });
  }

  private caseFailure(error: unknown): { terminationReason: string; message: string } {
    const value = error instanceof Error ? error.message : String(error);
    if (value.includes('MODEL_CALL_TIMEOUT')) {
      return {
        terminationReason: 'model_timeout',
        message: '模型响应超时，本案例未完成且不会计为通过；可稍后重试',
      };
    }
    if (/401|unauthori[sz]ed|invalid.{0,8}(api.?key|key)|api.?key.{0,8}(invalid|expired)/i.test(value)) {
      return {
        terminationReason: 'credential_rejected',
        message: '临时 API Key 已失效或被模型服务拒绝，请前往设置页重新测试',
      };
    }
    if (/Judge JSON|Model did not return JSON|JSON schema mismatch/.test(value)) {
      return {
        terminationReason: 'judge_parse_failed',
        message: 'Judge 返回格式无法解析，本案例未完成且不会计为通过',
      };
    }
    return {
      terminationReason: 'model_call_failed',
      message: '模型调用失败，本案例未完成且不会计为通过',
    };
  }
}

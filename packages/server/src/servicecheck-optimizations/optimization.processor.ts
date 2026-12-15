import { Process, Processor } from '@nestjs/bull';
import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ServiceCheckProjectService } from '../servicecheck-projects/servicecheck-project.service';
import { PromptVersion, PromptVersionDocument } from '../servicecheck-projects/prompt-version.schema';
import { TemporaryCredentialService } from '../temporary-credentials/temporary-credential.service';
import { inWorkspace } from '../workspace/workspace-isolation';
import { BaselineEvaluationService } from '../servicecheck-evaluations/baseline-evaluation.service';
import { BaselineEvaluation, BaselineEvaluationDocument } from '../servicecheck-evaluations/baseline-evaluation.schema';
import { EvaluationCaseRun, EvaluationCaseRunDocument } from '../servicecheck-evaluations/evaluation-case-run.schema';
import {
  EvaluationModelService,
  ModelConfigSnapshot,
  OptimizerExecutionError,
} from '../servicecheck-evaluations/evaluation-model.service';
import {
  OptimizationJobData,
  RUN_OPTIMIZATION_JOB,
  SERVICECHECK_OPTIMIZATION_QUEUE,
} from './optimization.service';
import { OptimizationTask, OptimizationTaskDocument } from './optimization-task.schema';
import { buildPromptDiff } from './prompt-diff';
import { ServiceCheckGovernanceStore } from '../servicecheck-governance/governance.store';
import { UserTestSessionService } from '../servicecheck-user-tests/user-test-session.service';

@Injectable()
@Processor(SERVICECHECK_OPTIMIZATION_QUEUE)
export class OptimizationProcessor {
  constructor(
    @InjectModel(OptimizationTask.name)
    private readonly taskModel: Model<OptimizationTaskDocument>,
    @InjectModel(BaselineEvaluation.name)
    private readonly evaluationModel: Model<BaselineEvaluationDocument>,
    @InjectModel(EvaluationCaseRun.name)
    private readonly caseRunModel: Model<EvaluationCaseRunDocument>,
    @InjectModel(PromptVersion.name)
    private readonly promptModel: Model<PromptVersionDocument>,
    private readonly credentials: TemporaryCredentialService,
    private readonly models: EvaluationModelService,
    private readonly projects: ServiceCheckProjectService,
    private readonly baselines: BaselineEvaluationService,
    private readonly governance: ServiceCheckGovernanceStore,
    @Optional() private readonly userTests?: UserTestSessionService,
  ) {}

  @Process({ name: RUN_OPTIMIZATION_JOB, concurrency: 2 })
  async run(job: { data: OptimizationJobData }) {
    const { workspaceId, taskId, provider } = job.data;
    const task = await this.taskModel.findOneAndUpdate(
      inWorkspace<OptimizationTaskDocument>(workspaceId, {
        _id: new Types.ObjectId(taskId), status: 'queued',
      }),
      { $set: { status: 'optimizing' } },
      { new: true },
    );
    if (!task) {
      await this.governance.releaseTask(workspaceId, taskId);
      return;
    }
    try {
      const [baseline, prompt, runs] = await Promise.all([
        this.evaluationModel.findOne(inWorkspace<BaselineEvaluationDocument>(workspaceId, {
          _id: task.baselineEvaluationId, projectId: task.projectId,
        })),
        this.promptModel.findOne(inWorkspace<PromptVersionDocument>(workspaceId, {
          _id: task.baselinePromptVersionId, projectId: task.projectId, status: 'baseline',
        })),
        this.caseRunModel.find(inWorkspace<EvaluationCaseRunDocument>(workspaceId, {
          evaluationId: task.baselineEvaluationId,
          caseId: { $in: task.selectedCaseIds },
          visibility: 'public',
        })),
      ]);
      if (!baseline || !prompt || runs.length !== task.selectedCaseIds.length) {
        throw new Error('Frozen optimization input missing');
      }
      const apiKey = await this.credentials.resolveForWorker(workspaceId, provider);
      const optimizedResult = await this.models.optimize(
        apiKey,
        prompt.modelConfigSnapshot as unknown as ModelConfigSnapshot,
        prompt.content,
        runs.map((run) => ({
          caseId: run.caseId,
          transcript: run.transcript,
          findings: [
            ...run.hardRuleFindings,
            ...(run.judgeFinding ? [run.judgeFinding] : []),
          ],
        })),
      );
      const optimized = optimizedResult.output;
      const diff = buildPromptDiff(prompt.content, optimized.proposedPrompt);
      const candidate = await this.projects.createOptimizerPromptVersion(
        workspaceId,
        task.projectId.toString(),
        {
          content: optimized.proposedPrompt,
          parentVersionId: prompt._id.toString(),
          changeSummary: optimized.changeSummary,
          sourceOptimizationTaskId: task._id.toString(),
        },
      );
      await this.userTests?.recordBusinessEvent(workspaceId, task.projectId.toString(), 'generated_candidate', {
        baselineEvaluationId: task.baselineEvaluationId.toString(),
        optimizationTaskId: task._id.toString(),
        candidatePromptVersionId: candidate._id.toString(),
      });
      const riskReasons = [...new Set([...optimized.riskReasons, ...diff.riskReasons])];
      await this.taskModel.updateOne({ _id: task._id }, {
        $set: {
          candidatePromptVersionId: candidate._id,
          changeSummary: optimized.changeSummary,
          diagnosis: optimized.diagnosis,
          riskLevel: diff.riskLevel,
          riskReasons,
          promptDiff: {
            added: diff.added,
            removed: diff.removed,
            changedCharRatio: diff.changedCharRatio,
          },
          optimizerTelemetry: optimizedResult.telemetry,
        },
        $push: {
          trajectory: {
            step: 'candidate_generated',
            at: new Date().toISOString(),
            inputRefs: optimized.evidenceCaseIds,
            decision: `${optimized.diagnosis}；风险级别 ${diff.riskLevel}`,
            outputRefs: [candidate._id.toString()],
          },
        },
      });
      if (diff.riskLevel === 'high') {
        await this.taskModel.updateOne({ _id: task._id }, {
          $set: { status: 'waiting_pre_review' },
          $push: {
            trajectory: {
              step: 'high_risk_pre_review_required',
              at: new Date().toISOString(),
              inputRefs: [candidate._id.toString()],
              decision: `候选触发高风险规则，已阻断自动回归：${riskReasons.join('；')}`,
              outputRefs: [],
            },
          },
        });
        await this.governance.releaseTask(workspaceId, taskId);
        return;
      }
      const regression = await this.baselines.startRegression(workspaceId, {
        projectId: task.projectId,
        baselineEvaluation: baseline,
        candidatePromptVersionId: candidate._id,
        candidatePromptHash: candidate.contentHash,
        optimizationTaskId: task._id,
        targetCaseIds: [...task.selectedCaseIds],
        provider,
      });
      const regressionId = regression._id as Types.ObjectId;
      await this.taskModel.updateOne({ _id: task._id }, {
        $set: { status: 'regression_queued', regressionEvaluationId: regressionId },
        $push: {
          regressionRounds: {
            round: 1,
            candidatePromptVersionId: candidate._id.toString(),
            evaluationId: regressionId.toString(),
            trigger: 'automatic',
            note: '低风险候选自动运行一次回归',
            targetGate: {
              status: 'pending',
              caseIds: [...task.selectedCaseIds],
              passed: 0,
              total: task.selectedCaseIds.length,
              critical: 0,
              incomplete: 0,
            },
            status: 'queued',
            createdAt: new Date().toISOString(),
          },
          trajectory: {
            step: 'regression_queued',
            at: new Date().toISOString(),
            inputRefs: [baseline._id.toString(), candidate._id.toString()],
            decision: '使用与基线相同的公开集、隐藏集、模型、知识库、Judge 与规则运行一次回归',
            outputRefs: [regressionId.toString()],
          },
        },
      });
    } catch (error) {
      const current = await this.taskModel.findOne(
        inWorkspace<OptimizationTaskDocument>(workspaceId, { _id: task._id }),
      );
      if (current?.candidatePromptVersionId) {
        try {
          await this.projects.decideCandidate(
            workspaceId,
            task.projectId.toString(),
            current.candidatePromptVersionId.toString(),
            task.baselinePromptVersionId.toString(),
            'rejected',
          );
        } catch {
          // The candidate may already have transitioned; the task still records the failure below.
        }
      }
      await this.taskModel.updateOne({ _id: task._id }, {
        $set: {
          status: 'failed',
          active: false,
          errorMessage: error instanceof OptimizerExecutionError
            ? error.message
            : '候选生成或回归启动失败；未自动采纳任何 Prompt',
          ...(error instanceof OptimizerExecutionError
            ? { optimizerTelemetry: error.telemetry }
            : {}),
        },
      });
      await this.governance.releaseTask(workspaceId, taskId);
    }
  }
}

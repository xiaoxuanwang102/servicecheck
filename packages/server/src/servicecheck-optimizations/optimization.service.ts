import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
  Optional,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ServiceCheckProjectService } from '../servicecheck-projects/servicecheck-project.service';
import { TemporaryCredentialService } from '../temporary-credentials/temporary-credential.service';
import { inWorkspace, workspaceObjectId } from '../workspace/workspace-isolation';
import {
  BaselineEvaluation,
  BaselineEvaluationDocument,
} from '../servicecheck-evaluations/baseline-evaluation.schema';
import {
  EvaluationCaseRun,
  EvaluationCaseRunDocument,
} from '../servicecheck-evaluations/evaluation-case-run.schema';
import { OptimizationTask, OptimizationTaskDocument } from './optimization-task.schema';
import { DemoExperienceService } from '../servicecheck-evaluations/demo-experience.service';
import { ServiceCheckGovernanceStore, TaskReservationResult } from '../servicecheck-governance/governance.store';
import { PromptVersion, PromptVersionDocument } from '../servicecheck-projects/prompt-version.schema';
import { BaselineEvaluationService } from '../servicecheck-evaluations/baseline-evaluation.service';
import { buildPromptDiff } from './prompt-diff';
import type { CredentialProvider } from '../temporary-credentials/credential.types';
import { UserTestSessionService } from '../servicecheck-user-tests/user-test-session.service';

export const SERVICECHECK_OPTIMIZATION_QUEUE = 'servicecheck-optimization';
export const RUN_OPTIMIZATION_JOB = 'run-optimization';

export interface OptimizationJobData {
  workspaceId: string;
  taskId: string;
  provider: CredentialProvider;
}

export type OptimizationTraceExportFormat = 'json' | 'jsonl';

export interface OptimizationTraceExport {
  filename: string;
  contentType: 'application/json; charset=utf-8' | 'application/x-ndjson; charset=utf-8';
  body: string;
}

@Injectable()
export class OptimizationService {
  constructor(
    @InjectModel(OptimizationTask.name)
    private readonly taskModel: Model<OptimizationTaskDocument>,
    @InjectModel(BaselineEvaluation.name)
    private readonly evaluationModel: Model<BaselineEvaluationDocument>,
    @InjectModel(EvaluationCaseRun.name)
    private readonly caseRunModel: Model<EvaluationCaseRunDocument>,
    @InjectQueue(SERVICECHECK_OPTIMIZATION_QUEUE)
    private readonly queue: {
      add: (name: string, data: OptimizationJobData, options?: Record<string, unknown>) => Promise<unknown>;
    },
    private readonly projects: ServiceCheckProjectService,
    private readonly credentials: TemporaryCredentialService,
    private readonly demos: DemoExperienceService,
    private readonly governance: ServiceCheckGovernanceStore,
    @InjectModel(PromptVersion.name)
    private readonly promptModel: Model<PromptVersionDocument>,
    private readonly baselines: BaselineEvaluationService,
    @Optional() private readonly userTests?: UserTestSessionService,
  ) {}

  async start(
    workspaceId: string,
    projectId: string,
    input: { baselineEvaluationId?: string; selectedCaseIds?: string[] },
  ) {
    const project = await this.projects.getById(workspaceId, projectId);
    if (!input.baselineEvaluationId || !Types.ObjectId.isValid(input.baselineEvaluationId)) {
      throw new NotFoundException('基线评测不存在');
    }
    const baseline = await this.evaluationModel.findOne(
      inWorkspace<BaselineEvaluationDocument>(workspaceId, {
        _id: new Types.ObjectId(input.baselineEvaluationId),
        projectId: project.project._id,
        kind: 'baseline',
        status: { $in: ['completed', 'completed_with_errors'] },
      }),
    );
    if (!baseline) throw new NotFoundException('已完成的基线评测不存在');
    if (baseline.isDemo) {
      throw new BadRequestException('演示报告为只读数据；请先运行一次真实基线评测，再生成候选 Prompt');
    }
    const failedRuns = await this.caseRunModel.find(
      inWorkspace<EvaluationCaseRunDocument>(workspaceId, {
        evaluationId: baseline._id,
        visibility: 'public',
        status: 'completed',
        passed: false,
      }),
    );
    const available = new Set(failedRuns.map((item) => item.caseId));
    const selected = input.selectedCaseIds?.length
      ? [...new Set(input.selectedCaseIds)].filter((id) => available.has(id))
      : [...available];
    if (!selected.length) throw new BadRequestException('基线中没有可用于优化的公开失败案例');

    const provider = project.project.modelConfig.provider;
    const credential = await this.credentials.status(workspaceId, provider);
    if (!credential.configured) {
      throw new PreconditionFailedException('临时 API Key 已过期，请先到设置页重新配置');
    }
    if (await this.taskModel.exists(inWorkspace<OptimizationTaskDocument>(workspaceId, { active: true }))) {
      throw new ConflictException('当前工作区已有优化任务等待完成或人工决策');
    }
    let task: OptimizationTaskDocument;
    try {
      task = await this.taskModel.create({
        workspaceId: workspaceObjectId(workspaceId),
        projectId: project.project._id,
        baselineEvaluationId: baseline._id,
        baselinePromptVersionId: baseline.promptVersionId,
        selectedCaseIds: selected,
        status: 'queued',
        active: true,
        trajectory: [{
          step: 'input_frozen',
          at: new Date().toISOString(),
          inputRefs: [baseline._id.toString(), ...selected],
          decision: '冻结基线及用户选择的公开失败案例；隐藏案例不可见',
          outputRefs: [],
        }],
      });
    } catch (error: any) {
      if (error?.code === 11000) throw new ConflictException('当前工作区已有优化任务等待完成或人工决策');
      throw error;
    }
    const taskId = (task._id as Types.ObjectId).toString();
    const reservation = await this.governance.reserveTask(workspaceId, taskId);
    if (reservation !== 'acquired') {
      await this.taskModel.updateOne(
        { _id: task._id },
        { $set: { status: 'failed', active: false, errorMessage: this.reservationMessage(reservation) } },
      );
      this.throwReservation(reservation);
    }
    try {
      await this.queue.add(
        RUN_OPTIMIZATION_JOB,
        { workspaceId, taskId, provider },
        { attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
      );
    } catch {
      await this.governance.releaseTask(workspaceId, taskId);
      await this.taskModel.updateOne(
        { _id: task._id },
        { $set: { status: 'failed', active: false, errorMessage: '优化任务加入队列失败，请稍后重试' } },
      );
      throw new ConflictException('优化任务加入队列失败，请稍后重试');
    }
    return task;
  }

  async list(workspaceId: string, projectId: string) {
    await this.projects.getById(workspaceId, projectId);
    await this.demos.ensureForProject(workspaceId, projectId);
    return this.taskModel.find(inWorkspace<OptimizationTaskDocument>(workspaceId, {
      projectId: new Types.ObjectId(projectId),
    })).sort({ createdAt: -1 });
  }

  async get(workspaceId: string, projectId: string, taskId: string) {
    await this.projects.getById(workspaceId, projectId);
    if (!Types.ObjectId.isValid(taskId)) throw new NotFoundException('优化任务不存在');
    const task = await this.taskModel.findOne(inWorkspace<OptimizationTaskDocument>(workspaceId, {
      _id: new Types.ObjectId(taskId),
      projectId: new Types.ObjectId(projectId),
    }));
    if (!task) throw new NotFoundException('优化任务不存在');
    return task;
  }

  async exportTrace(
    workspaceId: string,
    projectId: string,
    taskId: string,
    format: OptimizationTraceExportFormat,
  ): Promise<OptimizationTraceExport> {
    const projectDetail = await this.projects.getById(workspaceId, projectId);
    if (!Types.ObjectId.isValid(taskId)) throw new NotFoundException('优化任务不存在');
    const projectObjectId = new Types.ObjectId(projectId);
    const task = await this.taskModel.findOne(inWorkspace<OptimizationTaskDocument>(workspaceId, {
      _id: new Types.ObjectId(taskId),
      projectId: projectObjectId,
    }));
    if (!task) throw new NotFoundException('优化任务不存在');

    const evaluationIds = [...new Set([
      task.baselineEvaluationId?.toString(),
      task.regressionEvaluationId?.toString(),
      ...(task.regressionRounds || []).flatMap((round) => [round.evaluationId, round.fullEvaluationId]),
    ].filter((id): id is string => Boolean(id)))].map((id) => new Types.ObjectId(id));
    const evaluations = evaluationIds.length
      ? await this.evaluationModel.find(inWorkspace<BaselineEvaluationDocument>(workspaceId, {
          _id: { $in: evaluationIds },
          projectId: projectObjectId,
        }))
      : [];
    const publicRuns = evaluationIds.length
      ? await this.caseRunModel.find(inWorkspace<EvaluationCaseRunDocument>(workspaceId, {
          evaluationId: { $in: evaluationIds },
          projectId: projectObjectId,
          visibility: 'public',
        })).sort({ evaluationId: 1, caseId: 1 })
      : [];

    const exportedAt = new Date().toISOString();
    const metadata = {
      recordType: 'metadata',
      schemaVersion: 'servicecheck-trace-v1',
      exportedAt,
      product: 'ServiceCheck',
      project: {
        id: projectId,
        name: projectDetail.project.name,
        isDemo: Boolean(projectDetail.project.isDemo),
      },
      privacy: {
        anonymousWorkspaceReference: 'excluded',
        providerAuthentication: 'excluded',
        hiddenCaseContentIncluded: false,
        hiddenCases: 'aggregate_only',
      },
    };
    const optimization = {
      recordType: 'optimization_task',
      id: taskId,
      status: task.status,
      isDemo: Boolean(task.isDemo),
      baselineEvaluationId: task.baselineEvaluationId.toString(),
      baselinePromptVersionId: task.baselinePromptVersionId.toString(),
      candidatePromptVersionId: task.candidatePromptVersionId?.toString(),
      regressionEvaluationId: task.regressionEvaluationId?.toString(),
      regressionRounds: this.scrubSensitiveKeys(task.regressionRounds || []),
      selectedPublicCaseIds: [...task.selectedCaseIds],
      changeSummary: task.changeSummary,
      diagnosis: task.diagnosis,
      riskLevel: task.riskLevel,
      riskReasons: [...(task.riskReasons || [])],
      promptDiff: task.promptDiff,
      optimizerTelemetry: this.scrubSensitiveKeys(task.optimizerTelemetry),
      trajectory: (task.trajectory || []).map((entry) => ({
        step: entry.step,
        at: entry.at,
        inputRefs: [...(entry.inputRefs || [])],
        decision: entry.decision,
        outputRefs: [...(entry.outputRefs || [])],
      })),
      report: this.publicReport(task.report),
      humanDecision: task.humanDecision
        ? {
            decision: task.humanDecision.decision,
            note: task.humanDecision.note,
            decidedAt: task.humanDecision.decidedAt,
          }
        : undefined,
      failed: task.status === 'failed',
      createdAt: this.dateString((task as any).createdAt),
      updatedAt: this.dateString((task as any).updatedAt),
    };
    const evaluationRecords = evaluations.map((evaluation) => ({
      recordType: 'evaluation',
      id: evaluation._id.toString(),
      kind: evaluation.kind,
      stage: evaluation.stage,
      targetCaseIds: [...(evaluation.targetCaseIds || [])],
      parentGateEvaluationId: evaluation.parentGateEvaluationId?.toString(),
      isDemo: Boolean(evaluation.isDemo),
      status: evaluation.status,
      promptVersionId: evaluation.promptVersionId.toString(),
      knowledgeBaseVersionId: evaluation.knowledgeBaseVersionId.toString(),
      testSetVersion: evaluation.testSetVersion,
      frozenConfig: this.safeFrozenConfig(evaluation.frozenConfig),
      summary: this.publicEvaluationSummary(evaluation.summary),
      startedAt: this.dateString(evaluation.startedAt),
      completedAt: this.dateString(evaluation.completedAt),
    }));
    const publicCaseRecords = publicRuns.map((run) => ({
      recordType: 'public_case_run',
      id: run._id.toString(),
      evaluationId: run.evaluationId.toString(),
      caseId: run.caseId,
      category: run.category,
      title: run.title,
      visibility: 'public' as const,
      isDemo: Boolean(run.isDemo),
      status: run.status,
      transcript: (run.transcript || []).map((turn) => ({
        role: turn.role,
        content: turn.content,
        turn: turn.turn,
        at: turn.at,
        model: turn.model,
        latencyMs: turn.latencyMs,
        usage: this.scrubSensitiveKeys(turn.usage),
        toolCalls: this.scrubSensitiveKeys(turn.toolCalls),
      })),
      terminationReason: run.terminationReason,
      hardRuleFindings: this.scrubSensitiveKeys(run.hardRuleFindings),
      judgeFinding: this.scrubSensitiveKeys(run.judgeFinding),
      passed: run.passed,
      critical: run.critical,
      usage: this.scrubSensitiveKeys(run.usage),
      metrics: this.scrubSensitiveKeys(run.metrics),
      failed: Boolean(run.errorMessage),
    }));
    const payload = this.scrubSensitiveKeys({
      metadata,
      optimization,
      evaluations: evaluationRecords,
      publicCaseRuns: publicCaseRecords,
    });
    const extension = format === 'jsonl' ? 'jsonl' : 'json';
    const filename = `servicecheck-trace-${taskId.slice(-10)}-${exportedAt.slice(0, 10)}.${extension}`;
    if (format === 'jsonl') {
      const records = [metadata, optimization, ...evaluationRecords, ...publicCaseRecords]
        .map((record) => JSON.stringify(this.scrubSensitiveKeys(record)))
        .join('\n');
      return {
        filename,
        contentType: 'application/x-ndjson; charset=utf-8',
        body: `${records}\n`,
      };
    }
    return {
      filename,
      contentType: 'application/json; charset=utf-8',
      body: `${JSON.stringify(payload, null, 2)}\n`,
    };
  }

  async decide(
    workspaceId: string,
    projectId: string,
    taskId: string,
    input: { decision?: string; note?: string },
  ) {
    if (input.decision !== 'accepted' && input.decision !== 'rejected') {
      throw new BadRequestException('请选择采纳或拒绝候选版本');
    }
    const task = await this.get(workspaceId, projectId, taskId);
    if (task.isDemo) throw new ConflictException('演示任务为只读数据，不能修改人工决策');
    if (task.status !== 'awaiting_decision' || !task.candidatePromptVersionId) {
      throw new ConflictException('该优化任务尚未进入人工决策阶段');
    }
    await this.projects.decideCandidate(
      workspaceId,
      projectId,
      task.candidatePromptVersionId.toString(),
      task.baselinePromptVersionId.toString(),
      input.decision,
    );
    task.status = input.decision;
    task.active = false;
    task.humanDecision = {
      decision: input.decision,
      note: (input.note || '').slice(0, 500),
      decidedAt: new Date().toISOString(),
    };
    await task.save();
    await this.userTests?.recordBusinessEvent(workspaceId, projectId, 'made_decision', {
      baselineEvaluationId: task.baselineEvaluationId.toString(),
      optimizationTaskId: task._id.toString(),
      candidatePromptVersionId: task.candidatePromptVersionId.toString(),
      regressionEvaluationId: task.regressionEvaluationId?.toString(),
    });
    return task;
  }

  async reviewAndRunRegression(
    workspaceId: string,
    projectId: string,
    taskId: string,
    input: { action?: string; editedPrompt?: string; note?: string },
  ) {
    const task = await this.get(workspaceId, projectId, taskId);
    if (task.isDemo) throw new ConflictException('演示任务为只读数据，不能发起回归');
    if (!['waiting_pre_review', 'awaiting_decision', 'target_gate_failed', 'regression_failed'].includes(task.status)) {
      throw new ConflictException('该任务当前不需要人工预审或手动回归');
    }
    const action = input.action;
    if (action !== 'confirm' && action !== 'edit_and_run') {
      throw new BadRequestException('请选择确认候选或编辑后回归');
    }
    if ((task.status === 'awaiting_decision' || task.status === 'target_gate_failed' || task.status === 'regression_failed') && action !== 'edit_and_run') {
      throw new BadRequestException('已有回归记录时，请先编辑为新的候选子版本再手动回归');
    }
    const baseline = await this.evaluationModel.findOne(
      inWorkspace<BaselineEvaluationDocument>(workspaceId, {
        _id: task.baselineEvaluationId,
        projectId: task.projectId,
        kind: 'baseline',
        status: { $in: ['completed', 'completed_with_errors'] },
      }),
    );
    if (!baseline) throw new NotFoundException('基线评测不存在');

    let candidateId = task.candidatePromptVersionId;
    if (!candidateId) throw new NotFoundException('候选 Prompt 版本不存在');
    const originalCandidateId = candidateId.toString();
    const editedContent = (input.editedPrompt || '').trim();
    if (action === 'edit_and_run' && !editedContent) {
      throw new BadRequestException('请填写编辑后的候选 Prompt');
    }
    let candidate = await this.promptModel.findOne(inWorkspace<PromptVersionDocument>(workspaceId, {
      _id: candidateId,
      projectId: task.projectId,
      status: 'candidate',
    }));
    if (!candidate) throw new NotFoundException('候选 Prompt 版本不存在');
    const parentCandidateContent = candidate.content;
    const project = await this.projects.getById(workspaceId, projectId);
    const provider = project.project.modelConfig.provider;
    const credential = await this.credentials.status(workspaceId, provider);
    if (!credential.configured) {
      throw new PreconditionFailedException('临时 API Key 已过期，请先到设置页重新配置');
    }
    const reservation = await this.governance.reserveTask(workspaceId, taskId);
    if (reservation !== 'acquired') this.throwReservation(reservation);

    const previousStatus = task.status;
    try {
      let editDiff: { added: string[]; removed: string[]; changedCharRatio: number } | undefined;
      if (action === 'edit_and_run') {
        const diff = buildPromptDiff(parentCandidateContent, editedContent);
        editDiff = {
          added: diff.added,
          removed: diff.removed,
          changedCharRatio: diff.changedCharRatio,
        };
        candidate = await this.projects.createHumanEditedCandidate(workspaceId, projectId, {
          content: editedContent,
          parentVersionId: candidateId.toString(),
          changeSummary: (input.note || '人工预审编辑后回归').slice(0, 500),
          sourceOptimizationTaskId: task._id.toString(),
        });
        candidateId = candidate._id as Types.ObjectId;
      }
      if (!candidate) throw new NotFoundException('候选 Prompt 版本不存在');
      const regression = await this.baselines.startRegression(workspaceId, {
        projectId: task.projectId,
        baselineEvaluation: baseline,
        candidatePromptVersionId: candidateId,
        candidatePromptHash: candidate.contentHash,
        optimizationTaskId: task._id as Types.ObjectId,
        targetCaseIds: [...task.selectedCaseIds],
        provider,
      });
      const regressionId = (regression._id as Types.ObjectId).toString();
      await this.taskModel.updateOne(
        inWorkspace<OptimizationTaskDocument>(workspaceId, { _id: task._id }),
        {
          $set: {
            status: 'regression_queued',
            candidatePromptVersionId: candidateId,
            regressionEvaluationId: regression._id,
          },
          $unset: { report: 1, humanDecision: 1, errorMessage: 1 },
          $push: {
            regressionRounds: {
              round: (task.regressionRounds?.length || 0) + 1,
              candidatePromptVersionId: candidateId.toString(),
            evaluationId: regressionId,
              trigger: action === 'edit_and_run' ? 'human_edit' : 'pre_review_confirmed',
              note: (input.note || '').slice(0, 500),
              editDiff,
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
              step: action === 'edit_and_run' ? 'candidate_edited_and_regression_queued' : 'pre_review_confirmed',
              at: new Date().toISOString(),
              inputRefs: [originalCandidateId],
              decision: (input.note || (action === 'edit_and_run' ? '人工编辑候选后手动回归' : '人工确认高风险候选并运行回归')).slice(0, 500),
              outputRefs: [candidateId.toString(), regressionId],
            },
          },
        },
      );
      if (action === 'edit_and_run') {
        await this.userTests?.recordBusinessEvent(workspaceId, projectId, 'edited_diff', {
          baselineEvaluationId: task.baselineEvaluationId.toString(),
          optimizationTaskId: task._id.toString(),
          candidatePromptVersionId: candidateId.toString(),
          regressionEvaluationId: regressionId,
        });
      }
      return this.get(workspaceId, projectId, taskId);
    } catch (error) {
      await this.governance.releaseTask(workspaceId, taskId);
      await this.taskModel.updateOne(
        inWorkspace<OptimizationTaskDocument>(workspaceId, { _id: task._id }),
        { $set: { status: previousStatus } },
      );
      throw error;
    }
  }

  private publicReport(report?: Record<string, unknown>) {
    if (!report) return undefined;
    const value = report as any;
    return {
      conditionsMatch: Boolean(value.conditionsMatch),
      counts: this.scrubSensitiveKeys(value.counts),
      publicCases: Array.isArray(value.publicCases)
        ? value.publicCases.map((item: any) => ({
            caseId: item.caseId,
            title: item.title,
            classification: item.classification,
            baseline: this.scrubSensitiveKeys(item.baseline),
            candidate: this.scrubSensitiveKeys(item.candidate),
          }))
        : [],
      hidden: value.hidden
        ? {
            baseline: this.hiddenAggregate(value.hidden.baseline),
            candidate: this.hiddenAggregate(value.hidden.candidate),
            passedDelta: Number(value.hidden.passedDelta || 0),
            criticalDelta: Number(value.hidden.criticalDelta || 0),
          }
        : undefined,
      usageComparison: this.scrubSensitiveKeys(value.usageComparison),
    };
  }

  private publicEvaluationSummary(summary?: BaselineEvaluation['summary']) {
    if (!summary) return undefined;
    return {
      total: summary.total,
      completed: summary.completed,
      passed: summary.passed,
      failed: summary.failed,
      incomplete: summary.incomplete,
      critical: summary.critical,
      passRate: summary.passRate,
      public: this.hiddenAggregate(summary.public),
      hidden: this.hiddenAggregate(summary.hidden),
      metrics: this.scrubSensitiveKeys(summary.metrics),
    };
  }

  private hiddenAggregate(value: any) {
    if (!value) return { total: 0, passed: 0, critical: 0 };
    return {
      total: Number(value.total || 0),
      passed: Number(value.passed || 0),
      critical: Number(value.critical || 0),
    };
  }

  private safeFrozenConfig(config: Record<string, unknown>) {
    return this.scrubSensitiveKeys({
      model: config.model,
      evaluation: config.evaluation,
      promptHash: config.promptHash,
      knowledgeHash: config.knowledgeHash,
      publicCaseIds: config.publicCaseIds,
      hiddenCaseCount: config.hiddenCaseCount,
      caseSources: config.caseSources,
    });
  }

  private scrubSensitiveKeys(value: unknown): any {
    if (Array.isArray(value)) return value.map((item) => this.scrubSensitiveKeys(item));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !/(workspace.?id|api.?key|secret|credential|authorization|password|raw.?response|raw.?output|response.?body|response.?text)/i.test(key))
        .map(([key, item]) => [key, this.scrubSensitiveKeys(item)]),
    );
  }

  private dateString(value?: Date | string): string | undefined {
    if (!value) return undefined;
    return value instanceof Date ? value.toISOString() : String(value);
  }

  private reservationMessage(result: TaskReservationResult): string {
    if (result === 'workspace_busy') return '当前工作区已有任务正在运行，请等待完成后重试';
    if (result === 'daily_quota') return '今天的任务额度已用完，请明天再试';
    return '公开体验当前任务较多，请稍后重试';
  }

  private throwReservation(result: TaskReservationResult): never {
    const message = this.reservationMessage(result);
    if (result === 'workspace_busy') throw new ConflictException(message);
    throw new HttpException(message, 429);
  }
}

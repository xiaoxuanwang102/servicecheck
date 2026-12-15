import {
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
} from './baseline-evaluation.schema';
import {
  EvaluationCaseRun,
  EvaluationCaseRunDocument,
} from './evaluation-case-run.schema';
import {
  SERVICECHECK_ALL_CASES,
  SERVICECHECK_CASE_SOURCES,
  SERVICECHECK_TEST_SET_VERSION,
} from './evaluation-cases';
import { DemoExperienceService } from './demo-experience.service';
import { ServiceCheckGovernanceStore, TaskReservationResult } from '../servicecheck-governance/governance.store';
import type { CredentialProvider } from '../temporary-credentials/credential.types';
import { providerLabel } from '../temporary-credentials/provider-registry';
import { UserTestSessionService } from '../servicecheck-user-tests/user-test-session.service';

export const SERVICECHECK_BASELINE_QUEUE = 'servicecheck-baseline';
export const RUN_BASELINE_JOB = 'run-baseline';

export interface BaselineJobData {
  workspaceId: string;
  experimentId: string;
  provider: CredentialProvider;
}

@Injectable()
export class BaselineEvaluationService {
  constructor(
    @InjectModel(BaselineEvaluation.name)
    private readonly evaluationModel: Model<BaselineEvaluationDocument>,
    @InjectModel(EvaluationCaseRun.name)
    private readonly caseRunModel: Model<EvaluationCaseRunDocument>,
    @InjectQueue(SERVICECHECK_BASELINE_QUEUE)
    private readonly queue: {
      add: (name: string, data: BaselineJobData, options?: Record<string, unknown>) => Promise<unknown>;
    },
    private readonly projects: ServiceCheckProjectService,
    private readonly credentials: TemporaryCredentialService,
    private readonly demos: DemoExperienceService,
    private readonly governance: ServiceCheckGovernanceStore,
    @Optional() private readonly userTests?: UserTestSessionService,
  ) {}

  async start(workspaceId: string, projectId: string) {
    const detail = await this.projects.getById(workspaceId, projectId);
    const provider = detail.project.modelConfig.provider;
    const credential = await this.credentials.status(workspaceId, provider);
    if (!credential.configured) {
      throw new PreconditionFailedException(
        `请先在设置页配置并测试 ${providerLabel(provider)} API Key`,
      );
    }
    const active = await this.evaluationModel.exists(
      inWorkspace<BaselineEvaluationDocument>(workspaceId, {
        status: { $in: ['queued', 'running'] },
      }),
    );
    if (active) throw new ConflictException('当前工作区已有评测任务正在运行');

    let evaluation: BaselineEvaluationDocument;
    try {
      evaluation = await this.evaluationModel.create({
        workspaceId: workspaceObjectId(workspaceId),
        kind: 'baseline',
        stage: 'baseline',
        projectId: detail.project._id,
        promptVersionId: detail.promptVersion!._id,
        knowledgeBaseVersionId: detail.knowledgeBaseVersion!._id,
        testSetVersion: SERVICECHECK_TEST_SET_VERSION,
        frozenConfig: {
          model: { ...detail.promptVersion!.modelConfigSnapshot },
          evaluation: { ...detail.promptVersion!.evaluationConfigSnapshot },
          promptHash: detail.promptVersion!.contentHash,
          knowledgeHash: detail.knowledgeBaseVersion!.contentHash,
          publicCaseIds: SERVICECHECK_ALL_CASES.filter((item) => item.visibility === 'public').map((item) => item.id),
          hiddenCaseCount: SERVICECHECK_ALL_CASES.filter((item) => item.visibility === 'hidden').length,
          caseSources: SERVICECHECK_CASE_SOURCES.map((source) => ({ ...source })),
        },
        status: 'queued',
        active: true,
      });
    } catch (error: any) {
      if (error?.code === 11000) {
        throw new ConflictException('当前工作区已有评测任务正在运行');
      }
      throw error;
    }
    const evaluationId = evaluation._id as Types.ObjectId;
    const reservation = await this.governance.reserveTask(workspaceId, evaluationId.toString());
    if (reservation !== 'acquired') {
      await this.evaluationModel.updateOne(
        { _id: evaluationId },
        { $set: { status: 'failed', active: false, errorMessage: this.reservationMessage(reservation) } },
      );
      this.throwReservation(reservation);
    }
    try {
      await this.queue.add(
        RUN_BASELINE_JOB,
        {
          workspaceId,
          experimentId: evaluationId.toString(),
          provider,
        },
        { attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
      );
      await this.userTests?.recordBusinessEvent(workspaceId, projectId, 'ran_baseline', {
        baselineEvaluationId: evaluationId.toString(),
      });
    } catch {
      await this.governance.releaseTask(workspaceId, evaluationId.toString());
      await this.evaluationModel.updateOne(
        { _id: evaluationId },
        { $set: { status: 'failed', active: false, errorMessage: '评测任务加入队列失败，请稍后重试' } },
      );
      throw new ConflictException('评测任务加入队列失败，请稍后重试');
    }
    return evaluation;
  }

  async startRegression(
    workspaceId: string,
    input: {
      projectId: Types.ObjectId;
      baselineEvaluation: BaselineEvaluationDocument;
      candidatePromptVersionId: Types.ObjectId;
      candidatePromptHash: string;
      optimizationTaskId: Types.ObjectId;
      targetCaseIds: string[];
      provider: CredentialProvider;
    },
  ) {
    const publicCaseIds = new Set(
      SERVICECHECK_ALL_CASES.filter((item) => item.visibility === 'public').map((item) => item.id),
    );
    const targetCaseIds = [...new Set(input.targetCaseIds)];
    if (!targetCaseIds.length || targetCaseIds.some((caseId) => !publicCaseIds.has(caseId))) {
      throw new ConflictException('目标案例版本不匹配，请重新从基线失败案例发起优化');
    }
    let evaluation: BaselineEvaluationDocument;
    try {
      evaluation = await this.evaluationModel.create({
        workspaceId: workspaceObjectId(workspaceId),
        kind: 'regression',
        stage: 'target_gate',
        targetCaseIds,
        projectId: input.projectId,
        promptVersionId: input.candidatePromptVersionId,
        knowledgeBaseVersionId: input.baselineEvaluation.knowledgeBaseVersionId,
        baselineEvaluationId: input.baselineEvaluation._id,
        optimizationTaskId: input.optimizationTaskId,
        testSetVersion: input.baselineEvaluation.testSetVersion,
        frozenConfig: {
          ...input.baselineEvaluation.frozenConfig,
          promptHash: input.candidatePromptHash,
        },
        status: 'queued',
        active: true,
      });
    } catch (error: any) {
      if (error?.code === 11000) throw new ConflictException('当前工作区已有评测任务正在运行');
      throw error;
    }
    const evaluationId = evaluation._id as Types.ObjectId;
    try {
      await this.queue.add(
        RUN_BASELINE_JOB,
        {
          workspaceId,
          experimentId: evaluationId.toString(),
          provider: input.provider,
        },
        { attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
      );
    } catch {
      await this.evaluationModel.updateOne(
        { _id: evaluationId },
        { $set: { status: 'failed', active: false, errorMessage: '回归任务加入队列失败，请稍后重试' } },
      );
      throw new ConflictException('回归任务加入队列失败，请稍后重试');
    }
    return evaluation;
  }

  async startFullRegression(
    workspaceId: string,
    input: {
      gateEvaluation: BaselineEvaluationDocument;
      provider: CredentialProvider;
    },
  ) {
    if (
      input.gateEvaluation.kind !== 'regression' ||
      input.gateEvaluation.stage !== 'target_gate' ||
      !input.gateEvaluation.baselineEvaluationId ||
      !input.gateEvaluation.optimizationTaskId
    ) {
      throw new ConflictException('目标案例验证记录不完整，无法启动完整回归');
    }
    let evaluation: BaselineEvaluationDocument;
    try {
      evaluation = await this.evaluationModel.create({
        workspaceId: workspaceObjectId(workspaceId),
        kind: 'regression',
        stage: 'full_regression',
        targetCaseIds: [...(input.gateEvaluation.targetCaseIds || [])],
        parentGateEvaluationId: input.gateEvaluation._id,
        projectId: input.gateEvaluation.projectId,
        promptVersionId: input.gateEvaluation.promptVersionId,
        knowledgeBaseVersionId: input.gateEvaluation.knowledgeBaseVersionId,
        baselineEvaluationId: input.gateEvaluation.baselineEvaluationId,
        optimizationTaskId: input.gateEvaluation.optimizationTaskId,
        testSetVersion: input.gateEvaluation.testSetVersion,
        frozenConfig: { ...input.gateEvaluation.frozenConfig },
        status: 'queued',
        active: true,
      });
    } catch (error: any) {
      if (error?.code === 11000) throw new ConflictException('当前工作区已有评测任务正在运行');
      throw error;
    }
    const evaluationId = evaluation._id as Types.ObjectId;
    try {
      await this.queue.add(
        RUN_BASELINE_JOB,
        {
          workspaceId,
          experimentId: evaluationId.toString(),
          provider: input.provider,
        },
        { attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
      );
    } catch {
      await this.evaluationModel.updateOne(
        { _id: evaluationId },
        { $set: { status: 'failed', active: false, errorMessage: '完整回归加入队列失败，请稍后重试' } },
      );
      throw new ConflictException('完整回归加入队列失败，请稍后重试');
    }
    return evaluation;
  }

  async list(workspaceId: string, projectId: string) {
    await this.projects.getById(workspaceId, projectId);
    await this.demos.ensureForProject(workspaceId, projectId);
    return this.evaluationModel
      .find(inWorkspace<BaselineEvaluationDocument>(workspaceId, {
        projectId: this.objectId(projectId),
        kind: 'baseline',
      }))
      .sort({ createdAt: -1 });
  }

  async get(workspaceId: string, projectId: string, evaluationId: string) {
    await this.projects.getById(workspaceId, projectId);
    await this.demos.ensureForProject(workspaceId, projectId);
    if (!Types.ObjectId.isValid(evaluationId)) throw new NotFoundException('基线评测不存在');
    const evaluation = await this.evaluationModel.findOne(
      inWorkspace<BaselineEvaluationDocument>(workspaceId, {
        _id: new Types.ObjectId(evaluationId),
        projectId: this.objectId(projectId),
        kind: 'baseline',
      }),
    );
    if (!evaluation) throw new NotFoundException('基线评测不存在');
    const publicCases = await this.caseRunModel
      .find(inWorkspace<EvaluationCaseRunDocument>(workspaceId, {
        evaluationId: evaluation._id,
        visibility: 'public',
      }))
      .sort({ caseId: 1 });
    return { evaluation, publicCases, hiddenSummary: evaluation.summary?.hidden || null };
  }

  private objectId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('项目不存在');
    return new Types.ObjectId(id);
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

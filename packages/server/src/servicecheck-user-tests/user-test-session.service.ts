import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { UserTestSession, UserTestSessionDocument } from './user-test-session.schema';
import { ServiceCheckProject, ServiceCheckProjectDocument } from '../servicecheck-projects/project.schema';
import { BaselineEvaluation, BaselineEvaluationDocument } from '../servicecheck-evaluations/baseline-evaluation.schema';
import { OptimizationTask, OptimizationTaskDocument } from '../servicecheck-optimizations/optimization-task.schema';

const ACTIONS: Record<string, string> = {
  viewed_demo: '查看演示项目',
  configured_key: '配置临时模型 Key',
  created_project: '新建项目',
  uploaded_knowledge: '上传知识库',
  ran_baseline: '运行基线评测',
  viewed_failure: '查看失败证据',
  generated_candidate: '生成候选 Prompt',
  edited_diff: '编辑 Prompt Diff',
  ran_regression: '完成回归',
  made_decision: '做出采纳或拒绝决定',
};
const SYSTEM_ACTIONS = new Set(['edited_diff', 'ran_regression', 'made_decision', 'generated_candidate', 'ran_baseline']);

export type UserTestBusinessEvent = 'ran_baseline' | 'generated_candidate' | 'edited_diff' | 'ran_regression' | 'made_decision';

@Injectable()
export class UserTestSessionService {
  constructor(
    @InjectModel(UserTestSession.name) private readonly sessions: Model<UserTestSessionDocument>,
    @InjectModel(ServiceCheckProject.name) private readonly projects?: Model<ServiceCheckProjectDocument>,
    @InjectModel(BaselineEvaluation.name) private readonly evaluations?: Model<BaselineEvaluationDocument>,
    @InjectModel(OptimizationTask.name) private readonly optimizations?: Model<OptimizationTaskDocument>,
  ) {}

  async list(workspaceId: string) {
    return this.sessions.find({ workspaceId: new Types.ObjectId(workspaceId) }).sort({ createdAt: -1 });
  }

  async start(workspaceId: string, participantCode?: string, projectId?: string) {
    const code = String(participantCode ?? '').trim().toUpperCase();
    if (!/^P-[A-Z0-9]{3,12}$/.test(code)) {
      throw new BadRequestException('匿名编号格式应为 P-001 或 P-TEST01，不要填写姓名、邮箱或手机号。');
    }
    if (!projectId || !Types.ObjectId.isValid(projectId)) throw new BadRequestException('请选择本次测试使用的真实项目。');
    if (this.projects && !await this.projects.exists({ _id: new Types.ObjectId(projectId), workspaceId: new Types.ObjectId(workspaceId), isDemo: false })) {
      throw new NotFoundException('未找到当前工作区的真实项目；演示项目不能作为用户测试结果。');
    }
    return this.sessions.create({
      workspaceId: new Types.ObjectId(workspaceId), participantCode: code, taskStartedAt: new Date(),
      projectId: new Types.ObjectId(projectId), actions: [], editedDiff: false, completedRegression: false,
      finalDecision: 'undecided', feedback: '', hardestStep: '', observerNotes: '',
    });
  }

  async addAction(workspaceId: string, id: string, code?: string) {
    const label = code ? ACTIONS[code] : undefined;
    if (!label) throw new BadRequestException('未知的测试操作。');
    if (SYSTEM_ACTIONS.has(code!)) throw new BadRequestException('该操作必须由真实业务流程自动记录，不能手工勾选。');
    const updated = await this.sessions.findOneAndUpdate(
      { _id: this.objectId(id), workspaceId: new Types.ObjectId(workspaceId), taskEndedAt: { $exists: false } },
      {
        $push: { actions: { code, label, at: new Date() } },
        ...(code === 'edited_diff' ? { $set: { editedDiff: true } } : {}),
        ...(code === 'ran_regression' ? { $set: { completedRegression: true } } : {}),
      },
      { new: true },
    );
    if (!updated) throw new NotFoundException('未找到进行中的用户测试，可能已结束或不属于当前工作区。');
    return updated;
  }

  async recordBusinessEvent(
    workspaceId: string,
    projectId: string,
    code: UserTestBusinessEvent,
    refs: { baselineEvaluationId?: string; optimizationTaskId?: string; candidatePromptVersionId?: string; regressionEvaluationId?: string } = {},
  ) {
    const label = ACTIONS[code];
    const set: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(refs)) {
      if (value && Types.ObjectId.isValid(value)) set[key] = new Types.ObjectId(value);
    }
    if (code === 'edited_diff') set.editedDiff = true;
    if (code === 'ran_regression') set.completedRegression = true;
    const filter = {
      workspaceId: new Types.ObjectId(workspaceId), projectId: new Types.ObjectId(projectId),
      taskEndedAt: { $exists: false }, 'actions.code': { $ne: code },
    };
    return this.sessions.findOneAndUpdate(
      filter,
      { $set: set, $push: { actions: { code, label, at: new Date() } } },
      { new: true, sort: { createdAt: -1 } },
    );
  }

  async finish(workspaceId: string, id: string, input: {
    finalDecision?: string; feedback?: string; taskSucceeded?: boolean;
    hardestStep?: string; usabilityScore?: number; observerNotes?: string;
  }) {
    if (!['accepted', 'rejected', 'undecided'].includes(input.finalDecision ?? '')) {
      throw new BadRequestException('最终决定必须是采纳、拒绝或暂不决定。');
    }
    const feedback = String(input.feedback ?? '').trim();
    if (feedback.length > 2000) throw new BadRequestException('反馈不能超过 2000 字。');
    const hardestStep = String(input.hardestStep ?? '').trim();
    const observerNotes = String(input.observerNotes ?? '').trim();
    if (!hardestStep || hardestStep.length > 500) throw new BadRequestException('请填写最困难步骤，且不超过 500 字。');
    if (!Number.isInteger(input.usabilityScore) || Number(input.usabilityScore) < 1 || Number(input.usabilityScore) > 5) {
      throw new BadRequestException('易用度评分必须是 1 到 5 的整数。');
    }
    if (typeof input.taskSucceeded !== 'boolean') throw new BadRequestException('请选择本次任务是否成功。');
    if (observerNotes.length > 1000) throw new BadRequestException('观察者备注不能超过 1000 字。');
    const current = await this.sessions.findOne({ _id: this.objectId(id), workspaceId: new Types.ObjectId(workspaceId) });
    if (!current) throw new NotFoundException('未找到该用户测试记录。');
    if (current.taskEndedAt) throw new BadRequestException('这次用户测试已经结束，不能重复提交。');
    let outcomeMetrics: UserTestSession['outcomeMetrics'];
    if (input.finalDecision !== 'undecided') {
      if (!current.optimizationTaskId || !current.regressionEvaluationId || !current.completedRegression || !this.optimizations || !this.evaluations) {
        throw new BadRequestException('采纳或拒绝候选前，必须在本次测试中真实完成回归。');
      }
      const task = await this.optimizations.findOne({
        _id: current.optimizationTaskId, workspaceId: new Types.ObjectId(workspaceId), projectId: current.projectId,
        candidatePromptVersionId: current.candidatePromptVersionId, regressionEvaluationId: current.regressionEvaluationId,
        status: { $in: ['awaiting_decision', 'accepted', 'rejected'] }, report: { $exists: true },
      });
      if (!task) throw new BadRequestException('绑定的优化任务或回归结果不存在，不能提交最终决定。');
      const [baseline, candidate] = await Promise.all([
        this.evaluations.findOne({ _id: task.baselineEvaluationId, workspaceId: new Types.ObjectId(workspaceId) }),
        this.evaluations.findOne({ _id: current.regressionEvaluationId, workspaceId: new Types.ObjectId(workspaceId), kind: 'regression' }),
      ]);
      if (!baseline?.summary || !candidate?.summary) throw new BadRequestException('基线或候选回归汇总不完整。');
      const counts = (task.report as any)?.counts ?? {};
      outcomeMetrics = {
        fixedCount: Number(counts.fixed ?? 0), regressionCount: Number(counts.regression ?? 0),
        baselinePassRate: baseline.summary.passRate, candidatePassRate: candidate.summary.passRate,
        candidateHumanEdited: (task.regressionRounds ?? []).some((round) => round.trigger === 'human_edit'),
      };
    }
    const endedAt = new Date();
    current.taskEndedAt = endedAt;
    current.durationSeconds = Math.max(0, Math.round((endedAt.getTime() - current.taskStartedAt.getTime()) / 1000));
    current.finalDecision = input.finalDecision as 'accepted' | 'rejected' | 'undecided';
    current.feedback = feedback;
    current.taskSucceeded = input.taskSucceeded;
    current.hardestStep = hardestStep;
    current.usabilityScore = Number(input.usabilityScore);
    current.observerNotes = observerNotes;
    if (outcomeMetrics) current.outcomeMetrics = outcomeMetrics;
    await current.save();
    return current;
  }

  async export(workspaceId: string, format: 'json' | 'csv') {
    const rows = await this.list(workspaceId);
    const safeRows = rows.map((row: any) => ({
      participantCode: row.participantCode,
      taskStartedAt: row.taskStartedAt,
      taskEndedAt: row.taskEndedAt ?? null,
      durationSeconds: row.durationSeconds ?? null,
      projectId: row.projectId?.toString(), baselineEvaluationId: row.baselineEvaluationId?.toString() ?? null,
      optimizationTaskId: row.optimizationTaskId?.toString() ?? null,
      candidatePromptVersionId: row.candidatePromptVersionId?.toString() ?? null,
      regressionEvaluationId: row.regressionEvaluationId?.toString() ?? null,
      actions: (row.actions ?? []).map((action: any) => ({ code: action.code, label: action.label, at: action.at })),
      editedDiff: Boolean(row.editedDiff), completedRegression: Boolean(row.completedRegression),
      finalDecision: row.finalDecision, feedback: row.feedback ?? '', taskSucceeded: row.taskSucceeded ?? null,
      hardestStep: row.hardestStep ?? '', usabilityScore: row.usabilityScore ?? null,
      observerNotes: row.observerNotes ?? '', outcomeMetrics: row.outcomeMetrics ?? null,
    }));
    if (format === 'json') return { filename: 'servicecheck-user-tests.json', contentType: 'application/json; charset=utf-8', body: JSON.stringify(safeRows, null, 2) };
    const csv = [
      ['participant_code', 'project_id', 'baseline_evaluation_id', 'optimization_task_id', 'candidate_prompt_version_id', 'regression_evaluation_id', 'started_at', 'ended_at', 'duration_seconds', 'action_codes', 'edited_diff', 'completed_regression', 'final_decision', 'task_succeeded', 'hardest_step', 'usability_score', 'observer_notes', 'fixed_count', 'regression_count', 'baseline_pass_rate', 'candidate_pass_rate', 'candidate_human_edited', 'feedback'],
      ...safeRows.map((row) => [row.participantCode, row.projectId, row.baselineEvaluationId, row.optimizationTaskId, row.candidatePromptVersionId, row.regressionEvaluationId, String(row.taskStartedAt), String(row.taskEndedAt ?? ''), String(row.durationSeconds ?? ''), row.actions.map((action: { code: string }) => action.code).join('|'), String(row.editedDiff), String(row.completedRegression), row.finalDecision, String(row.taskSucceeded ?? ''), row.hardestStep, String(row.usabilityScore ?? ''), row.observerNotes, String(row.outcomeMetrics?.fixedCount ?? ''), String(row.outcomeMetrics?.regressionCount ?? ''), String(row.outcomeMetrics?.baselinePassRate ?? ''), String(row.outcomeMetrics?.candidatePassRate ?? ''), String(row.outcomeMetrics?.candidateHumanEdited ?? ''), row.feedback]),
    ].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
    return { filename: 'servicecheck-user-tests.csv', contentType: 'text/csv; charset=utf-8', body: `\ufeff${csv}\n` };
  }

  private objectId(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('用户测试记录编号无效。');
    return new Types.ObjectId(id);
  }
}

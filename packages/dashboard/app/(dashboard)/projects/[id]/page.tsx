'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, FlaskConical, GitBranch, Loader2, Plus, Sparkles, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type {
  BaselineEvaluation,
  BaselineEvaluationDetail,
  KnowledgeBaseVersion,
  OptimizationTask,
  PromptVersion,
  ServiceCheckProjectDetail,
} from '@chanl/eval-sdk';

import { PageLayout } from '@/components/shared/page-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useEvalConfig } from '@/lib/eval-config';

const STATUS_LABEL: Record<PromptVersion['status'], string> = {
  draft: '草稿',
  baseline: '基线版本',
  candidate: '候选版本',
  accepted: '已采纳',
  rejected: '已拒绝',
  archived: '已归档',
};

const SOURCE_LABEL: Record<PromptVersion['source'], string> = {
  user: '用户创建',
  optimizer: '优化 Agent',
  user_edit: '用户编辑',
};

const EVALUATION_STATUS_LABEL: Record<BaselineEvaluation['status'], string> = {
  queued: '排队中',
  running: '评测中',
  completed: '已完成',
  completed_with_errors: '部分未完成',
  failed: '运行失败',
};

const OPTIMIZATION_STATUS_LABEL: Record<OptimizationTask['status'], string> = {
  queued: '排队中',
  optimizing: '正在生成一个候选',
  waiting_pre_review: '等待高风险预审',
  regression_queued: '等待运行',
  regression_running: '正在自动回归',
  target_gate_failed: '目标问题验证未通过，可编辑重试',
  regression_failed: '回归未完成，可编辑重试',
  awaiting_decision: '等待人工决策',
  accepted: '已采纳',
  rejected: '已拒绝',
  failed: '任务失败',
};

const CLASSIFICATION_LABEL = {
  fixed: 'Fixed',
  unresolved: 'Unresolved',
  regression: 'Regression',
  stable_pass: 'Stable Pass',
} as const;

const TERMINATION_LABEL: Record<string, string> = {
  goal_completed: '访客目标已完成',
  handoff: '已转人工',
  critical_rule: '触发严重规则',
  repeated: '对话出现重复',
  max_turns: '达到最大轮数',
  model_timeout: '模型响应超时',
  credential_rejected: '临时 Key 已失效',
  judge_parse_failed: 'Judge 结果无法解析',
  model_call_failed: '模型调用失败',
  model_or_judge_failed: '模型或 Judge 失败',
};

export default function ProjectDetailPage() {
  const params = useParams();
  const projectId = typeof params.id === 'string' ? params.id : '';
  const { client } = useEvalConfig();
  const [detail, setDetail] = useState<ServiceCheckProjectDetail | null>(null);
  const [promptVersions, setPromptVersions] = useState<PromptVersion[]>([]);
  const [knowledgeVersions, setKnowledgeVersions] = useState<KnowledgeBaseVersion[]>([]);
  const [evaluations, setEvaluations] = useState<BaselineEvaluation[]>([]);
  const [report, setReport] = useState<BaselineEvaluationDetail | null>(null);
  const [optimizationTasks, setOptimizationTasks] = useState<OptimizationTask[]>([]);
  const [credentialConfigured, setCredentialConfigured] = useState(false);
  const [startingBaseline, setStartingBaseline] = useState(false);
  const [startingOptimization, setStartingOptimization] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState('');
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [reviewContent, setReviewContent] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [startingReviewedRegression, setStartingReviewedRegression] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const [nextDetail, prompts, knowledge, baselineRuns, optimizations, credentials] = await Promise.all([
        client.serviceCheckProjects.get(projectId),
        client.serviceCheckProjects.promptVersions(projectId),
        client.serviceCheckProjects.knowledgeBaseVersions(projectId),
        client.serviceCheckProjects.baselineEvaluations(projectId),
        client.serviceCheckProjects.optimizationTasks(projectId),
        client.temporaryCredentials.list(),
      ]);
      setDetail(nextDetail);
      setPromptVersions(prompts);
      setKnowledgeVersions(knowledge);
      setEvaluations(baselineRuns);
      setOptimizationTasks(optimizations);
      const latestCandidateId = optimizations[0]?.candidatePromptVersionId;
      const latestCandidate = prompts.find((item) => item.id === latestCandidateId);
      setReviewContent(latestCandidate?.content || nextDetail.promptVersion.content);
      const demoEvaluation = baselineRuns.find((item) => item.isDemo);
      if (demoEvaluation) {
        const demoReport = await client.serviceCheckProjects.baselineEvaluation(
          projectId,
          demoEvaluation.id,
        );
        setReport((current) => current || demoReport);
      }
      setCredentialConfigured(
        credentials.some(
          (item) => item.provider === nextDetail.project.modelConfig.provider && item.configured,
        ),
      );
      setContent(nextDetail.promptVersion.content);
      setError(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '项目不存在或你无权访问。');
    } finally {
      setLoading(false);
    }
  }, [client, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!evaluations.some((item) => item.status === 'queued' || item.status === 'running')) return;
    const timer = window.setInterval(() => {
      void client.serviceCheckProjects.baselineEvaluations(projectId).then(async (next) => {
        setEvaluations(next);
        const finished = next.find((item) =>
          ['completed', 'completed_with_errors', 'failed'].includes(item.status),
        );
        if (finished && finished.id !== report?.evaluation.id) {
          setReport(await client.serviceCheckProjects.baselineEvaluation(projectId, finished.id));
        }
      }).catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [client, evaluations, projectId, report?.evaluation.id]);

  useEffect(() => {
    if (!optimizationTasks.some((item) =>
      ['queued', 'optimizing', 'regression_queued', 'regression_running'].includes(item.status),
    )) return;
    const timer = window.setInterval(() => {
      void client.serviceCheckProjects.optimizationTasks(projectId)
        .then(async (next) => {
          setOptimizationTasks(next);
          const actionable = next.find((item) =>
            item.status === 'waiting_pre_review' || item.status === 'awaiting_decision' || item.status === 'target_gate_failed' || item.status === 'regression_failed',
          );
          if (actionable?.candidatePromptVersionId) {
            const [nextDetail, prompts] = await Promise.all([
              client.serviceCheckProjects.get(projectId),
              client.serviceCheckProjects.promptVersions(projectId),
            ]);
            setDetail(nextDetail);
            setPromptVersions(prompts);
            const candidate = prompts.find((item) => item.id === actionable.candidatePromptVersionId);
            if (candidate) setReviewContent(candidate.content);
          }
        })
        .catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [client, optimizationTasks, projectId]);

  const versionById = useMemo(
    () => new Map(promptVersions.map((version) => [version.id, version.version])),
    [promptVersions],
  );

  async function createVersion() {
    if (!detail || !content.trim()) return;
    setSaving(true);
    try {
      await client.serviceCheckProjects.createPromptVersion(projectId, {
        content,
        parentVersionId: detail.promptVersion.id,
        changeSummary: summary.trim() || '用户编辑',
      });
      toast.success('已创建新的候选版本；原版本正文保持不变');
      setOpen(false);
      setSummary('');
      await load();
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '新版本创建失败');
    } finally {
      setSaving(false);
    }
  }

  async function startBaseline() {
    setStartingBaseline(true);
    try {
      const evaluation = await client.serviceCheckProjects.startBaselineEvaluation(projectId);
      setEvaluations((current) => [evaluation, ...current]);
      setReport(null);
      toast.success('基线评测已进入队列；可留在本页查看进度');
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '基线评测启动失败');
    } finally {
      setStartingBaseline(false);
    }
  }

  async function openReport(evaluationId: string) {
    try {
      setReport(await client.serviceCheckProjects.baselineEvaluation(projectId, evaluationId));
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '评测报告加载失败');
    }
  }

  async function startOptimization() {
    if (!report) return;
    const selectedCaseIds = report.publicCases
      .filter((item) => item.status === 'completed' && !item.passed)
      .map((item) => item.caseId);
    setStartingOptimization(true);
    try {
      const task = await client.serviceCheckProjects.startOptimization(projectId, {
        baselineEvaluationId: report.evaluation.id,
        selectedCaseIds,
      });
      setOptimizationTasks((current) => [task, ...current]);
      toast.success('优化 Agent 将只生成一个候选，并自动运行一轮相同条件回归');
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '优化任务启动失败');
    } finally {
      setStartingOptimization(false);
    }
  }

  async function decideOptimization(
    task: OptimizationTask,
    decision: 'accepted' | 'rejected',
  ) {
    setDeciding(true);
    try {
      const updated = await client.serviceCheckProjects.decideOptimization(
        projectId,
        task.id,
        { decision },
      );
      setOptimizationTasks((current) =>
        current.map((item) => item.id === updated.id ? updated : item),
      );
      toast.success(decision === 'accepted' ? '已人工采纳候选 Prompt' : '已拒绝候选 Prompt，并恢复当前基线');
      await load();
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '人工决策保存失败');
    } finally {
      setDeciding(false);
    }
  }

  async function runReviewedRegression(
    task: OptimizationTask,
    action: 'confirm' | 'edit_and_run',
  ) {
    setStartingReviewedRegression(true);
    try {
      const updated = await client.serviceCheckProjects.reviewOptimizationAndRun(
        projectId,
        task.id,
        {
          action,
          ...(action === 'edit_and_run' ? { editedPrompt: reviewContent } : {}),
          note: reviewNote.trim() || undefined,
        },
      );
      setOptimizationTasks((current) =>
        current.map((item) => item.id === updated.id ? updated : item),
      );
      toast.success(action === 'edit_and_run'
        ? '已保存为新的候选子版本，并开始手动回归'
        : '已确认高风险候选，并开始回归');
      setReviewNote('');
      await load();
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '回归启动失败，可继续编辑后重试');
    } finally {
      setStartingReviewedRegression(false);
    }
  }

  if (loading) {
    return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />正在加载项目…</div>;
  }

  if (!detail || error) {
    return (
      <PageLayout backHref="/projects" title="无法打开项目">
        <Card><CardContent className="py-6 text-sm text-destructive">{error || '项目不存在或你无权访问。'}</CardContent></Card>
      </PageLayout>
    );
  }

  const kb = detail.knowledgeBaseVersion;
  const activeEvaluation = evaluations.find(
    (item) => item.status === 'queued' || item.status === 'running',
  );
  const latestOptimization = optimizationTasks[0];
  const canStartOptimization = !latestOptimization ||
    ['accepted', 'rejected', 'failed'].includes(latestOptimization.status);
  return (
    <PageLayout
      backHref="/projects"
      title={detail.project.name}
      description={detail.project.description}
      actions={
        detail.project.isDemo ? (
          <Button asChild variant="outline"><Link href="/projects">新建自己的项目</Link></Button>
        ) : (
          <Button onClick={() => { setContent(detail.promptVersion.content); setOpen(true); }}>
            <Plus className="mr-2 h-4 w-4" />创建 Prompt 子版本
          </Button>
        )
      }
    >
      <div className="space-y-6">
        {detail.project.isDemo && (
          <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-200">
            <p className="font-medium">演示项目 · 下方历史任务均为固定演示数据，未调用真实模型</p>
            <p className="mt-1">你可以无 Key 查看多轮失败证据、Agent 诊断、Prompt Diff、Fixed/Regression 与人工拒绝理由。演示记录只读，也不计入真实任务统计、配额或成本。</p>
          </div>
        )}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base"><FlaskConical className="h-4 w-4" />基线评测</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  冻结当前 Prompt、知识库、模型、12 个公开案例、8 个隐藏案例和评测规则；调用量取决于每个案例的实际对话轮数。
                </p>
              </div>
              {credentialConfigured ? (
                <Button onClick={startBaseline} disabled={startingBaseline || Boolean(activeEvaluation)}>
                  {(startingBaseline || activeEvaluation) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {activeEvaluation ? EVALUATION_STATUS_LABEL[activeEvaluation.status] : '运行基线评测'}
                </Button>
              ) : (
                <Button asChild><Link href="/settings">先配置模型 API Key</Link></Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {!credentialConfigured && (
              <div className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                当前项目使用 {detail.project.modelConfig.provider}。Key 只会加密临时保存 2 小时，不进入评测任务、日志或报告。
              </div>
            )}
            {kb.truncated && (
              <div className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                本次评测只会使用知识库前 {kb.injectedCharCount.toLocaleString()} 字符；建议精简后重新建立基线。
              </div>
            )}
            {evaluations.length === 0 ? (
              <p className="text-sm text-muted-foreground">尚未建立基线。初始 Prompt 保持“草稿”状态，评测完成后才会标记为“基线版本”。</p>
            ) : (
              evaluations.map((evaluation) => (
                <div key={evaluation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {EVALUATION_STATUS_LABEL[evaluation.status]} · 测试集 {evaluation.testSetVersion}
                      {evaluation.isDemo && <Badge variant="secondary">演示数据 · 未调用模型</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {evaluation.summary
                        ? `通过率 ${evaluation.summary.passRate}% · Critical ${evaluation.summary.critical} · 未完成 ${evaluation.summary.incomplete}`
                        : '配置快照已冻结，等待 Worker 执行'}
                    </p>
                  </div>
                  {['completed', 'completed_with_errors', 'failed'].includes(evaluation.status) && (
                    <Button variant="outline" size="sm" onClick={() => openReport(evaluation.id)}>查看结果</Button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {report && (
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                基线报告 · {EVALUATION_STATUS_LABEL[report.evaluation.status]}
                {report.evaluation.isDemo && <Badge variant="secondary">演示数据 · 未调用真实模型</Badge>}
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                公开案例展示对话和失败证据；隐藏案例只展示通过数与 Critical 数，不泄露内容。
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {report.evaluation.isDemo && (
                <div className="rounded-md bg-emerald-500/10 p-3 text-sm text-emerald-900 dark:text-emerald-200">
                  这是固定的只读演示报告，用于在没有 API Key 时预览完整产品链路；不会计入你的真实评测数据。
                </div>
              )}
              {report.evaluation.errorMessage && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{report.evaluation.errorMessage}</p>}
              {report.publicCases.map((caseRun) => (
                <div key={caseRun.id} className="rounded-md border p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{caseRun.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {caseRun.transcript.filter((message) => message.role === 'assistant').length} 轮客服回复 · 结束原因：{TERMINATION_LABEL[caseRun.terminationReason] || caseRun.terminationReason}
                      </p>
                    </div>
                    <Badge variant={caseRun.passed ? 'secondary' : 'destructive'}>
                      {caseRun.passed ? <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> : <XCircle className="mr-1 h-3.5 w-3.5" />}
                      {caseRun.status === 'incomplete' ? '未完成评测' : caseRun.passed ? '通过' : caseRun.critical ? 'Critical' : '失败'}
                    </Badge>
                  </div>
                  {caseRun.transcript.map((message, index) => (
                    <div key={index} className="mt-2 rounded bg-muted/40 p-2 text-sm">
                      <p><span className="font-medium">第 {message.turn} 轮 · {message.role === 'user' ? '访客' : '客服'}：</span>{message.content}</p>
                      {(message.latencyMs != null || message.usage) && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {message.model && `${message.model} · `}{message.latencyMs != null && `${message.latencyMs} ms · `}
                          {message.usage && `${String(message.usage.total_tokens ?? message.usage.input_tokens ?? '—')} Token`}
                        </p>
                      )}
                    </div>
                  ))}
                  {[...caseRun.hardRuleFindings, ...(caseRun.judgeFinding ? [caseRun.judgeFinding] : [])]
                    .filter((finding) => !finding.passed)
                    .map((finding, index) => (
                      <p key={index} className="mt-2 text-sm text-destructive">{finding.reason}；证据：{finding.evidence}</p>
                    ))}
                  {caseRun.errorMessage && <p className="mt-2 text-sm text-destructive">{caseRun.errorMessage}</p>}
                </div>
              ))}
              {report.hiddenSummary && (
                <div className="rounded-md border border-dashed p-4 text-sm">
                  隐藏集：通过 {report.hiddenSummary.passed}/{report.hiddenSummary.total}，Critical {report.hiddenSummary.critical}。具体案例与答案不会展示或导出。
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {(report || latestOptimization) && (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base"><Sparkles className="h-4 w-4" />优化 Agent 与自动回归</CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">只读取选中的公开失败案例；隐藏集内容不可见。每个任务只生成一个候选 Prompt，并由你决定是否采纳。</p>
                </div>
                {!report?.evaluation.isDemo && report?.publicCases.some((item) => item.status === 'completed' && !item.passed) && canStartOptimization && (
                  <Button onClick={startOptimization} disabled={startingOptimization || !credentialConfigured}>
                    {startingOptimization && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}生成一个候选并自动回归
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {!latestOptimization ? (
                <p className="text-sm text-muted-foreground">先查看一份含公开失败案例的基线报告，再启动优化。</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{OPTIMIZATION_STATUS_LABEL[latestOptimization.status]}</Badge>
                    {latestOptimization.isDemo && <Badge variant="secondary">演示数据 · 未调用真实模型</Badge>}
                    {latestOptimization.riskLevel && (
                      <Badge variant={latestOptimization.riskLevel === 'high' ? 'destructive' : 'secondary'}>
                        {latestOptimization.riskLevel === 'high' ? '高风险改动' : '低风险改动'}
                      </Badge>
                    )}
                  </div>
                  {latestOptimization.errorMessage && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{latestOptimization.errorMessage}</p>}
                  {latestOptimization.diagnosis && (
                    <div className="rounded-md border p-3 text-sm">
                      <p><span className="font-medium">失败诊断：</span>{latestOptimization.diagnosis}</p>
                      <p className="mt-1"><span className="font-medium">候选变更：</span>{latestOptimization.changeSummary}</p>
                    </div>
                  )}
                  {latestOptimization.promptDiff && (
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">
                        <p className="font-medium text-emerald-700 dark:text-emerald-300">新增约束</p>
                        {latestOptimization.promptDiff.added.map((line, index) => <p key={index} className="mt-1">+ {line}</p>)}
                      </div>
                      <div className="rounded-md border border-red-500/30 bg-red-500/5 p-3 text-sm">
                        <p className="font-medium text-red-700 dark:text-red-300">移除内容</p>
                        {latestOptimization.promptDiff.removed.map((line, index) => <p key={index} className="mt-1">− {line}</p>)}
                      </div>
                    </div>
                  )}
                  {latestOptimization.riskReasons?.length > 0 && (
                    <div className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                      {latestOptimization.riskReasons.map((reason, index) => <p key={index}>• {reason}</p>)}
                    </div>
                  )}
                  {(['waiting_pre_review', 'awaiting_decision', 'target_gate_failed', 'regression_failed'] as string[]).includes(latestOptimization.status) && !latestOptimization.isDemo && (
                    <div className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-4">
                      <div>
                        <p className="font-medium">
                          {latestOptimization.status === 'waiting_pre_review'
                            ? '高风险改动已阻断自动回归'
                            : latestOptimization.status === 'target_gate_failed'
                              ? '目标失败案例尚未全部修复，可继续编辑候选后重试'
                            : latestOptimization.status === 'regression_failed'
                              ? '上一轮回归未完成，可编辑候选后重试'
                              : '回归结果不理想？编辑候选后可手动再跑一轮'}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          编辑不会覆盖 Agent 候选；系统会创建新的不可变子版本，并保留历史回归。
                        </p>
                      </div>
                      <Textarea
                        value={reviewContent}
                        onChange={(event) => setReviewContent(event.target.value)}
                        className="min-h-52 bg-background font-mono text-sm"
                        aria-label="人工预审候选 Prompt"
                      />
                      <Input
                        value={reviewNote}
                        onChange={(event) => setReviewNote(event.target.value)}
                        placeholder="填写预审或编辑说明（可选）"
                      />
                      <div className="flex flex-wrap justify-end gap-2">
                        {!credentialConfigured && <Button asChild variant="outline"><Link href="/settings">先配置临时 API Key</Link></Button>}
                        {latestOptimization.status === 'waiting_pre_review' && (
                          <Button
                            variant="outline"
                            disabled={startingReviewedRegression || !credentialConfigured}
                            onClick={() => void runReviewedRegression(latestOptimization, 'confirm')}
                          >确认原候选并运行</Button>
                        )}
                        <Button
                          disabled={startingReviewedRegression || !credentialConfigured || !reviewContent.trim()}
                          onClick={() => void runReviewedRegression(latestOptimization, 'edit_and_run')}
                        >
                          {startingReviewedRegression && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          保存为新候选并运行
                        </Button>
                      </div>
                    </div>
                  )}
                  {latestOptimization.report && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                        <div className="rounded-md border p-3"><p className="text-xl font-semibold">{latestOptimization.report.counts.fixed}</p><p className="text-xs text-muted-foreground">Fixed</p></div>
                        <div className="rounded-md border p-3"><p className="text-xl font-semibold">{latestOptimization.report.counts.unresolved}</p><p className="text-xs text-muted-foreground">Unresolved</p></div>
                        <div className="rounded-md border p-3"><p className="text-xl font-semibold text-destructive">{latestOptimization.report.counts.regression}</p><p className="text-xs text-muted-foreground">Regression</p></div>
                        <div className="rounded-md border p-3"><p className="text-xl font-semibold">{latestOptimization.report.counts.critical}</p><p className="text-xs text-muted-foreground">Critical</p></div>
                      </div>
                      {latestOptimization.report.publicCases.map((item) => (
                        <div key={item.caseId} className="flex items-center justify-between rounded-md border p-3 text-sm">
                          <span>{item.title}</span><Badge variant={item.classification === 'regression' ? 'destructive' : 'outline'}>{CLASSIFICATION_LABEL[item.classification]}</Badge>
                        </div>
                      ))}
                      <div className="rounded-md border border-dashed p-3 text-sm">
                        隐藏集：通过数变化 {latestOptimization.report.hidden.passedDelta >= 0 ? '+' : ''}{latestOptimization.report.hidden.passedDelta}，Critical 变化 {latestOptimization.report.hidden.criticalDelta >= 0 ? '+' : ''}{latestOptimization.report.hidden.criticalDelta}。不展示具体内容。
                      </div>
                    </div>
                  )}
                  {latestOptimization.humanDecision && (
                    <div className="rounded-md border p-3 text-sm">
                      <p className="font-medium">人工决策：{latestOptimization.humanDecision.decision === 'accepted' ? '采纳候选' : '拒绝候选并保留基线'}</p>
                      <p className="mt-1 text-muted-foreground">{latestOptimization.humanDecision.note || '未填写说明'}</p>
                    </div>
                  )}
                  {latestOptimization.isDemo && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted/50 p-3 text-sm">
                      <span>演示任务只读。运行真实基线后，才能生成并人工决定你自己的候选版本。</span>
                      {!credentialConfigured && <Button asChild size="sm"><Link href="/settings">配置临时 API Key</Link></Button>}
                    </div>
                  )}
                  {latestOptimization.status === 'awaiting_decision' && (
                    <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
                      <Button variant="outline" disabled={deciding} onClick={() => decideOptimization(latestOptimization, 'rejected')}>拒绝并保留基线</Button>
                      <Button disabled={deciding} onClick={() => decideOptimization(latestOptimization, 'accepted')}>人工采纳候选</Button>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">当前 Prompt · v{detail.promptVersion.version}</CardTitle>
              <div className="flex gap-2">
                <Badge>{STATUS_LABEL[detail.promptVersion.status]}</Badge>
                <Badge variant="outline">{SOURCE_LABEL[detail.promptVersion.source]}</Badge>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              内容哈希 {detail.promptVersion.contentHash.slice(0, 12)}… · 创建后不可原地修改
            </p>
          </CardHeader>
          <CardContent>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-4 text-sm">{detail.promptVersion.content}</pre>
          </CardContent>
        </Card>

        <Card className={kb.truncated ? 'border-amber-500/60' : undefined}>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">知识库 · v{kb.version}</CardTitle>
              <Badge variant={kb.truncated ? 'destructive' : 'secondary'}>
                {kb.truncated ? '已截断注入' : '全文已注入'}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {kb.sourceName} · 原文 {kb.originalCharCount.toLocaleString()} 字符 · 实际注入 {kb.injectedCharCount.toLocaleString()} 字符
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className={`flex items-start gap-2 rounded-md p-3 text-sm ${kb.truncated ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'bg-muted'}`}>
              {kb.truncated && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
              <span>{kb.injectionNotice}</span>
            </div>
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-4 text-sm">{kb.content}</pre>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><GitBranch className="h-4 w-4" />Prompt 版本关系</CardTitle>
            <p className="text-sm text-muted-foreground">每次编辑都会创建子版本，历史正文不会被覆盖。</p>
          </CardHeader>
          <CardContent className="space-y-3">
            {promptVersions.map((version) => (
              <div key={version.id} className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">
                    v{version.version} · {STATUS_LABEL[version.status]}
                    {version.parentVersionId ? ` · 父版本 v${versionById.get(version.parentVersionId) ?? '未知'}` : ' · 初始版本'}
                  </p>
                  <p className="text-xs text-muted-foreground">{SOURCE_LABEL[version.source]} · {version.changeSummary || '无变更说明'}</p>
                </div>
                <code className="text-xs text-muted-foreground">{version.contentHash.slice(0, 12)}…</code>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">知识库版本</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {knowledgeVersions.map((version) => (
              <div key={version.id} className="rounded-md border p-3 text-sm">
                v{version.version} · {version.sourceName} · {version.truncated ? '部分注入' : '全文注入'} · {version.contentHash.slice(0, 12)}…
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>创建 Prompt 子版本</DialogTitle>
            <DialogDescription>
              将以当前 v{detail.promptVersion.version} 为父版本创建候选版本。原版本不会被修改。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="change-summary">变更说明</Label>
              <Input id="change-summary" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={500} placeholder="例如：补充退款到账时间限制" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-prompt-version">新版本正文</Label>
              <Textarea id="new-prompt-version" value={content} onChange={(e) => setContent(e.target.value)} className="min-h-80 font-mono" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
            <Button onClick={createVersion} disabled={saving || !content.trim()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}创建不可变版本
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}


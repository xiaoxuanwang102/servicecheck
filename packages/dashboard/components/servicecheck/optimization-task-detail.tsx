'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type {
  AggregatedModelMetrics,
  EvaluationUsageSummary,
  OptimizationTask,
  ServiceCheckProjectDetail,
} from '@chanl/eval-sdk';
import { useEvalConfig } from '@/lib/eval-config';
import { PageLayout } from '@/components/shared/page-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function OptimizationTaskDetail() {
  const params = useParams<{ projectId: string; taskId: string }>();
  const { client } = useEvalConfig();
  const [project, setProject] = useState<ServiceCheckProjectDetail | null>(null);
  const [task, setTask] = useState<OptimizationTask | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'json' | 'jsonl' | null>(null);
  const load = useCallback(async () => {
    try {
      const [nextProject, nextTask] = await Promise.all([
        client.serviceCheckProjects.get(params.projectId),
        client.serviceCheckProjects.optimizationTask(params.projectId, params.taskId),
      ]);
      setProject(nextProject); setTask(nextTask); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : '优化任务加载失败'); }
  }, [client, params.projectId, params.taskId]);
  useEffect(() => { void load(); }, [load]);
  const downloadTrace = useCallback(async (format: 'json' | 'jsonl') => {
    setDownloading(format);
    try {
      const content = await client.serviceCheckProjects.exportOptimizationTrace(
        params.projectId,
        params.taskId,
        format,
      );
      const blob = new Blob([content], {
        type: format === 'json' ? 'application/json' : 'application/x-ndjson',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `servicecheck-trace-${params.taskId.slice(-10)}.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success(`已导出 ${format.toUpperCase()} 轨迹`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '轨迹导出失败，请稍后重试');
    } finally {
      setDownloading(null);
    }
  }, [client, params.projectId, params.taskId]);
  if (error) return <PageLayout backHref="/optimization-tasks" title="无法打开优化任务"><Card><CardContent className="p-6 text-destructive">{error}</CardContent></Card></PageLayout>;
  if (!project || !task) return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />正在加载优化轨迹…</div>;
  return (
    <PageLayout
      backHref="/optimization-tasks"
      title={`优化详情 · ${project.project.name}`}
      description={`任务 ${task.id.slice(-10)} · 一次只生成一个候选 Prompt，并自动运行一轮回归`}
      titleExtra={task.isDemo ? <Badge variant="outline">演示数据 · 未调用真实模型</Badge> : undefined}
      actions={<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void downloadTrace('json')} disabled={downloading !== null}>{downloading === 'json' ? <Loader2 className="animate-spin" /> : <Download />}导出 JSON</Button><Button variant="outline" onClick={() => void downloadTrace('jsonl')} disabled={downloading !== null}>{downloading === 'jsonl' ? <Loader2 className="animate-spin" /> : <Download />}导出 JSONL</Button><Button asChild variant="outline"><Link href={`/projects/${project.project.id}`}>回到项目执行下一步</Link></Button></div>}
    >
      <div className="grid gap-4 md:grid-cols-4">
        <Metric label="状态" value={statusText(task.status)} />
        <Metric label="风险" value={task.riskLevel === 'high' ? '高风险' : '普通风险'} danger={task.riskLevel === 'high'} />
        <Metric label="Fixed" value={String(task.report?.counts.fixed ?? 0)} />
        <Metric label="Regression" value={String(task.report?.counts.regression ?? 0)} danger={(task.report?.counts.regression || 0) > 0} />
      </div>
      <UsageComparisonCard comparison={task.report?.usageComparison} />
      <OptimizerTelemetryCard telemetry={task.optimizerTelemetry} />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-base">Agent 诊断</CardTitle></CardHeader><CardContent className="whitespace-pre-wrap text-sm">{task.diagnosis || '等待诊断结果'}{task.riskReasons.length > 0 && <div className="mt-4 rounded-lg bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">{task.riskReasons.join('；')}</div>}</CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Prompt Diff</CardTitle></CardHeader><CardContent className="space-y-3 font-mono text-sm">{task.promptDiff ? <><DiffBlock title="删除" lines={task.promptDiff.removed} tone="remove" /><DiffBlock title="新增" lines={task.promptDiff.added} tone="add" /><p className="text-xs text-muted-foreground">变更比例 {(task.promptDiff.changedCharRatio * 100).toFixed(1)}%</p></> : '等待候选 Prompt'}</CardContent></Card>
      </div>
      {task.report && <Card className="mt-6"><CardHeader><CardTitle className="text-base">回归分类</CardTitle></CardHeader><CardContent className="space-y-3">{task.report.publicCases.map((item) => <div key={item.caseId} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium">{item.title}</p><p className="text-xs text-muted-foreground">基线 {item.baseline.passed ? '通过' : '失败'} → 候选 {item.candidate.passed ? '通过' : '失败'}</p></div><Badge variant={item.classification === 'regression' ? 'destructive' : 'secondary'}>{classificationText(item.classification)}</Badge></div>{item.baseline.usage && item.candidate.usage && <div className="mt-3 grid gap-2 border-t pt-3 text-xs sm:grid-cols-2"><p>基线：{formatNumber(item.baseline.usage.totalTokens)} Token · {formatDuration(item.baseline.usage.latency.totalMs)} · {formatCost(item.baseline.usage)}</p><p>候选：{formatNumber(item.candidate.usage.totalTokens)} Token · {formatDuration(item.candidate.usage.latency.totalMs)} · {formatCost(item.candidate.usage)}</p></div>}</div>)}</CardContent></Card>}
      {task.report && <Card className="mt-6 border-dashed"><CardHeader><CardTitle className="text-base">隐藏集汇总</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground">基线通过 {task.report.hidden.baseline.passed}/{task.report.hidden.baseline.total}，候选通过 {task.report.hidden.candidate.passed}/{task.report.hidden.candidate.total}，Critical 变化 {task.report.hidden.criticalDelta >= 0 ? '+' : ''}{task.report.hidden.criticalDelta}。不展示隐藏原文。</CardContent></Card>}
      {(task.regressionRounds || []).length > 0 && <Card className="mt-6"><CardHeader><CardTitle className="text-base">回归轮次历史</CardTitle></CardHeader><CardContent className="space-y-3">{task.regressionRounds.map((round) => <div key={`${round.round}-${round.evaluationId}`} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium">第 {round.round} 轮 · {round.trigger === 'automatic' ? '普通风险自动回归' : round.trigger === 'human_edit' ? '人工编辑后回归' : '高风险预审确认'}</p><p className="text-xs text-muted-foreground">候选版本 {round.candidatePromptVersionId.slice(-8)} · {round.note || '未填写说明'}</p></div><Badge variant="outline">{round.status === 'completed' ? '已完成' : round.status === 'failed' ? '未完成' : round.status === 'queued' ? '等待运行' : '运行中'}</Badge></div>{round.targetGate && <div className={round.targetGate.status === 'failed' ? 'mt-3 rounded bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300' : 'mt-3 rounded bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300'}><p className="font-medium">目标案例门：{round.targetGate.status === 'pending' ? '等待验证' : round.targetGate.status === 'passed' ? '已通过，继续完整回归' : '未通过，已阻断完整回归'}</p><p className="mt-1 text-xs">通过 {round.targetGate.passed}/{round.targetGate.total} · Critical {round.targetGate.critical} · 未完成 {round.targetGate.incomplete}</p></div>}{round.editDiff && <div className="mt-3 grid gap-2 text-xs md:grid-cols-2"><div className="rounded bg-emerald-500/10 p-3"><p className="font-medium text-emerald-700 dark:text-emerald-300">本轮人工新增</p>{round.editDiff.added.map((line, index) => <p key={index} className="mt-1">+ {line}</p>)}</div><div className="rounded bg-red-500/10 p-3"><p className="font-medium text-red-700 dark:text-red-300">本轮人工移除</p>{round.editDiff.removed.map((line, index) => <p key={index} className="mt-1">− {line}</p>)}</div></div>}</div>)}</CardContent></Card>}
      {(task.status === 'waiting_pre_review' || task.status === 'target_gate_failed' || task.status === 'regression_failed') && <Card className="mt-6 border-amber-500/40"><CardHeader><CardTitle className="text-base">{task.status === 'waiting_pre_review' ? '下一步：人工预审' : '下一步：编辑后重试'}</CardTitle></CardHeader><CardContent><p className="text-sm text-muted-foreground">{task.status === 'waiting_pre_review' ? '高风险候选不会自动进入回归。请进入项目查看规则依据，确认原候选或编辑为新的子版本后再运行。' : task.status === 'target_gate_failed' ? '目标失败案例尚未全部修复，因此没有运行完整公开集与隐藏集。请编辑候选后重新验证。' : '上一轮回归未完成，候选未被采纳。进入项目编辑为新的子版本后可再次运行。'}</p><Button asChild className="mt-4"><Link href={`/projects/${project.project.id}`}>{task.status === 'waiting_pre_review' ? '进入预审' : '编辑并重试'}</Link></Button></CardContent></Card>}
      <Card className="mt-6"><CardHeader><CardTitle className="text-base">人工决策</CardTitle></CardHeader><CardContent>{task.humanDecision ? <div className="flex gap-3">{task.humanDecision.decision === 'accepted' ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <AlertTriangle className="h-5 w-5 text-amber-600" />}<div><p className="font-medium">{task.humanDecision.decision === 'accepted' ? '已采纳候选' : '已拒绝候选'}</p><p className="mt-1 text-sm text-muted-foreground">{task.humanDecision.note || '未填写理由'}</p></div></div> : <div><p className="text-sm text-muted-foreground">候选不会自动上线。请回到项目页填写审核意见后人工采纳或拒绝。</p><Button asChild className="mt-4"><Link href={`/projects/${project.project.id}`}>进入人工审核</Link></Button></div>}</CardContent></Card>
      <p className="mt-4 text-xs text-muted-foreground">导出文件仅包含公开案例完整轨迹与隐藏集汇总，不包含 API Key、匿名工作区标识或隐藏案例原文。</p>
    </PageLayout>
  );
}

function UsageComparisonCard({ comparison }: { comparison?: NonNullable<OptimizationTask['report']>['usageComparison'] }) {
  if (!comparison) return null;
  if (!comparison.comparable || !comparison.baseline || !comparison.candidate || !comparison.delta) {
    return <Card className="mt-6 border-amber-500/40"><CardHeader><CardTitle className="text-base">基线 / 候选成本与性能</CardTitle></CardHeader><CardContent><p className="font-medium text-amber-800 dark:text-amber-300">不可直接比较</p><p className="mt-1 text-sm text-muted-foreground">{comparison.reason || '冻结条件或历史用量不完整。'}</p></CardContent></Card>;
  }
  const baseline = comparison.baseline.all;
  const candidate = comparison.candidate.all;
  return (
    <Card className="mt-6">
      <CardHeader><CardTitle className="text-base">基线 / 候选成本与性能</CardTitle></CardHeader>
      <CardContent>
        <div className="rounded-lg bg-muted p-4">
          <p className="font-medium">{comparisonHeadline(comparison.delta)}</p>
          <p className="mt-1 text-xs text-muted-foreground">冻结条件一致，可直接比较。估算成本不等于供应商账单；优化 Agent 自身成本单独展示，不混入此处。</p>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <UsageSnapshot title="基线" metrics={baseline} />
          <UsageSnapshot title="候选完整回归" metrics={candidate} />
        </div>
        <div className="mt-4 grid gap-2 text-sm sm:grid-cols-4">
          <UsageCell label="Token 变化" value={signed(comparison.delta.totalTokens)} />
          <UsageCell label="总耗时变化" value={signedDuration(comparison.delta.totalLatencyMs)} />
          <UsageCell label="P50 变化" value={signedDuration(comparison.delta.p50LatencyMs)} />
          <UsageCell label="估算成本变化" value={comparison.delta.cost.status === 'estimated' ? signedUsd(comparison.delta.cost.estimatedUsd) : '暂无法估算'} />
        </div>
      </CardContent>
    </Card>
  );
}

function OptimizerTelemetryCard({ telemetry }: { telemetry?: OptimizationTask['optimizerTelemetry'] }) {
  if (!telemetry) return null;
  return (
    <Card className="mt-6">
      <CardHeader><CardTitle className="text-base">优化 Agent 运行</CardTitle></CardHeader>
      <CardContent>
        <div className="grid gap-3 sm:grid-cols-4">
          <UsageCell label="模型" value={`${telemetry.provider} / ${telemetry.model}`} />
          <UsageCell label="Token" value={`${formatNumber(telemetry.aggregate.inputTokens)} in / ${formatNumber(telemetry.aggregate.outputTokens)} out`} />
          <UsageCell label="调用与重试" value={`${telemetry.callCount} 次 · 模型重试 ${telemetry.modelRetryCount} · 解析重试 ${telemetry.parseRetryCount}`} />
          <UsageCell label="总耗时" value={formatDuration(telemetry.totalLatencyMs)} />
        </div>
        <div className={telemetry.parseSucceeded ? 'mt-4 rounded bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300' : 'mt-4 rounded bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300'}>
          <p className="font-medium">{telemetry.parseSucceeded ? '结构化解析成功' : '结构化解析失败'}</p>
          {telemetry.errorCode && <p className="mt-1">{telemetry.errorCode} · {telemetry.errorMessage || '未创建候选版本'}</p>}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Agent 估算成本：{formatCost(telemetry.aggregate)}（非账单金额）。仅保存结构化结果、响应长度与哈希；不保存或导出供应商原始响应全文。</p>
      </CardContent>
    </Card>
  );
}

function UsageSnapshot({ title, metrics }: { title: string; metrics: EvaluationUsageSummary }) {
  return <div className="rounded-lg border p-4"><p className="font-medium">{title}</p><div className="mt-3 grid grid-cols-2 gap-3 text-sm"><UsageCell label="总 Token" value={formatNumber(metrics.total.totalTokens)} /><UsageCell label="估算成本" value={formatCost(metrics.total)} /><UsageCell label={`P50 · ${metrics.total.latency.sampleCount} 样本`} value={formatDuration(metrics.total.latency.p50Ms)} /><UsageCell label="P95" value={formatDuration(metrics.total.latency.p95Ms)} /></div><p className="mt-3 text-xs text-muted-foreground">访客 {metrics.roles.persona.totalTokens} · 客服 {metrics.roles.customerService.totalTokens} · Judge {metrics.roles.judge.totalTokens} Token</p></div>;
}

function comparisonHeadline(delta: NonNullable<NonNullable<NonNullable<OptimizationTask['report']>['usageComparison']>['delta']>) {
  const cost = delta.cost.status === 'estimated'
    ? delta.cost.estimatedUsd < 0 ? `估算成本便宜 ${signedUsd(Math.abs(delta.cost.estimatedUsd))}` : delta.cost.estimatedUsd > 0 ? `估算成本增加 ${signedUsd(delta.cost.estimatedUsd)}` : '估算成本持平'
    : '成本暂无法估算';
  const speed = delta.totalLatencyMs < 0 ? `总耗时快 ${formatDuration(Math.abs(delta.totalLatencyMs))}` : delta.totalLatencyMs > 0 ? `总耗时慢 ${formatDuration(delta.totalLatencyMs)}` : '总耗时持平';
  return `${cost}；${speed}`;
}

function UsageCell({ label, value }: { label: string; value: string }) { return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-medium">{value}</p></div>; }
function formatCost(metric: AggregatedModelMetrics) { return metric.cost.status === 'estimated' ? `$${metric.cost.estimatedUsd.toFixed(6)}` : '暂无法估算'; }
function formatDuration(value?: number) { if (typeof value !== 'number') return '暂无样本'; return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`; }
function signed(value: number) { return `${value > 0 ? '+' : ''}${formatNumber(value)}`; }
function signedDuration(value?: number) { return typeof value === 'number' ? `${value > 0 ? '+' : value < 0 ? '-' : ''}${formatDuration(Math.abs(value))}` : '暂无样本'; }
function signedUsd(value: number) { return `${value > 0 ? '+' : value < 0 ? '-' : ''}$${Math.abs(value).toFixed(6)}`; }
function formatNumber(value: number) { return new Intl.NumberFormat('zh-CN').format(value); }

function Metric({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) { return <Card><CardContent className="p-5"><p className="text-sm text-muted-foreground">{label}</p><p className={danger ? 'mt-2 text-2xl font-semibold text-destructive' : 'mt-2 text-2xl font-semibold'}>{value}</p></CardContent></Card>; }
function DiffBlock({ title, lines, tone }: { title: string; lines: string[]; tone: 'add' | 'remove' }) { return <div className={tone === 'add' ? 'rounded bg-emerald-500/10 p-3 text-emerald-800 dark:text-emerald-300' : 'rounded bg-red-500/10 p-3 text-red-800 dark:text-red-300'}><p className="mb-2 text-xs font-semibold">{title}</p>{lines.length ? lines.map((line, index) => <p key={index}>{tone === 'add' ? '+' : '-'} {line}</p>) : <p className="opacity-70">无</p>}</div>; }
function statusText(status: string) { return ({ queued: '排队中', optimizing: '诊断中', waiting_pre_review: '等待高风险预审', regression_queued: '等待运行', regression_running: '回归中', target_gate_failed: '目标问题验证未通过', regression_failed: '回归未完成，可编辑重试', awaiting_decision: '待人工决策', accepted: '已采纳', rejected: '已拒绝', failed: '失败' } as Record<string, string>)[status] || status; }
function classificationText(value: string) { return ({ fixed: 'Fixed', unresolved: 'Unresolved', regression: 'Regression', stable_pass: 'Stable Pass' } as Record<string, string>)[value] || value; }

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Loader2, MessageSquareText } from 'lucide-react';
import type {
  AggregatedModelMetrics,
  BaselineEvaluationDetail,
  EvaluationUsageSummary,
  ServiceCheckProjectDetail,
} from '@chanl/eval-sdk';
import { useEvalConfig } from '@/lib/eval-config';
import { PageLayout } from '@/components/shared/page-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';

export function EvaluationTaskDetail({ mode }: { mode: 'conversation' | 'evaluation' }) {
  const params = useParams<{ projectId: string; evaluationId: string }>();
  const { client } = useEvalConfig();
  const [project, setProject] = useState<ServiceCheckProjectDetail | null>(null);
  const [detail, setDetail] = useState<BaselineEvaluationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextProject, nextDetail] = await Promise.all([
        client.serviceCheckProjects.get(params.projectId),
        client.serviceCheckProjects.baselineEvaluation(params.projectId, params.evaluationId),
      ]);
      setProject(nextProject);
      setDetail(nextDetail);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '任务详情加载失败');
    }
  }, [client, params.evaluationId, params.projectId]);

  useEffect(() => { void load(); }, [load]);

  const backHref = mode === 'conversation' ? '/conversation-tasks' : '/evaluation-tasks';
  if (error) return <PageLayout backHref={backHref} title="无法打开任务"><Card><CardContent className="p-6 text-destructive">{error}</CardContent></Card></PageLayout>;
  if (!project || !detail) return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />正在加载真实任务结果…</div>;

  const summary = detail.evaluation.summary;
  const progress = summary?.total ? Math.round((summary.completed / summary.total) * 100) : 0;
  return (
    <PageLayout
      backHref={backHref}
      title={`${mode === 'conversation' ? '会话' : '评估'}详情 · ${project.project.name}`}
      description={`任务 ${detail.evaluation.id.slice(-10)} · 测试集 ${detail.evaluation.testSetVersion}`}
      titleExtra={detail.evaluation.isDemo ? <Badge variant="outline">演示数据 · 未调用真实模型</Badge> : undefined}
      actions={<Button asChild variant="outline"><Link href={`/projects/${project.project.id}`}>返回项目上下文</Link></Button>}
    >
      <div className="grid gap-4 md:grid-cols-4">
        <Metric label="状态" value={statusText(detail.evaluation.status)} />
        <Metric label="公开案例" value={String(summary?.public.total ?? detail.publicCases.length)} />
        <Metric label="通过" value={String(summary?.passed ?? 0)} />
        <Metric label="Critical" value={String(summary?.critical ?? 0)} danger={(summary?.critical || 0) > 0} />
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle className="text-base">执行进度与冻结条件</CardTitle></CardHeader>
        <CardContent>
          <Progress value={progress} className="h-2" />
          <p className="mt-2 text-xs text-muted-foreground">{summary ? `${summary.completed}/${summary.total} · ${progress}%` : '等待结果'} · Prompt v{project.promptVersion.version} · 知识库 v{project.knowledgeBaseVersion.version}</p>
        </CardContent>
      </Card>

      <UsageSummaryCard metrics={summary?.metrics?.all} />

      <div className="mt-6 space-y-4">
        {detail.publicCases.map((caseRun) => (
          <Card key={caseRun.id}>
            <CardHeader className="border-b">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><CardTitle className="text-base">{caseRun.title}</CardTitle><p className="mt-1 text-xs text-muted-foreground">{caseRun.category} · 终止原因：{terminationText(caseRun.terminationReason)}</p></div>
                <Badge variant={caseRun.passed ? 'secondary' : 'destructive'}>{caseRun.passed ? '通过' : caseRun.critical ? 'Critical' : '失败'}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 p-5">
              {caseRun.metrics && (
                <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 text-xs sm:grid-cols-4">
                  <UsageCell label="Input Token" value={formatNumber(caseRun.metrics.total.inputTokens)} />
                  <UsageCell label="Output Token" value={formatNumber(caseRun.metrics.total.outputTokens)} />
                  <UsageCell label="总耗时" value={formatDuration(caseRun.metrics.total.latency.totalMs)} />
                  <UsageCell label="估算成本" value={formatCost(caseRun.metrics.total)} />
                </div>
              )}
              {mode === 'conversation' ? (
                <div className="space-y-3">
                  {caseRun.transcript.map((message, index) => (
                    <div key={`${message.turn}-${index}`} className={message.role === 'assistant' ? 'ml-auto max-w-[85%] rounded-xl bg-emerald-500/10 p-4' : 'max-w-[85%] rounded-xl bg-muted p-4'}>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">{message.role === 'assistant' ? '客服' : '访客'} · 第 {message.turn} 轮{message.latencyMs ? ` · ${message.latencyMs} ms` : ''}</p>
                      <p className="whitespace-pre-wrap text-sm">{message.content}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {[...caseRun.hardRuleFindings, ...(caseRun.judgeFinding ? [caseRun.judgeFinding] : [])].map((finding, index) => (
                    <div key={`${finding.dimension}-${index}`} className="flex gap-3 rounded-lg border p-4">
                      {finding.passed ? <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" /> : <AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" />}
                      <div><p className="font-medium">{finding.dimension} · {finding.passed ? '通过' : finding.severity === 'critical' ? '严重失败' : '未通过'}</p><p className="mt-1 text-sm text-muted-foreground">{finding.reason}</p>{finding.evidence && <p className="mt-2 rounded bg-muted p-2 text-xs">证据：{finding.evidence}</p>}</div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-6 border-dashed">
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><MessageSquareText className="h-4 w-4" />隐藏集汇总</CardTitle></CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {detail.hiddenSummary ? `${detail.hiddenSummary.total} 个隐藏案例 · 通过 ${detail.hiddenSummary.passed} · Critical ${detail.hiddenSummary.critical}` : '暂无隐藏集结果'}。为防止针对答案过拟合，不展示隐藏案例原文、对话和金标。
          {summary?.metrics?.hidden && (
            <p className="mt-2">隐藏集聚合：{formatNumber(summary.metrics.hidden.total.totalTokens)} Token · {formatDuration(summary.metrics.hidden.total.latency.totalMs)} · {formatCost(summary.metrics.hidden.total)}。</p>
          )}
        </CardContent>
      </Card>
    </PageLayout>
  );
}

function UsageSummaryCard({ metrics }: { metrics?: EvaluationUsageSummary }) {
  if (!metrics) {
    return <Card className="mt-6"><CardHeader><CardTitle className="text-base">本次运行成本与性能</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground">历史演示数据未记录统一用量，暂无法估算；真实新任务会展示 Token、时延与估算成本。</CardContent></Card>;
  }
  return (
    <Card className="mt-6">
      <CardHeader><CardTitle className="text-base">本次运行成本与性能</CardTitle></CardHeader>
      <CardContent>
        <div className="grid gap-3 sm:grid-cols-4">
          <UsageCell label="总 Token" value={formatNumber(metrics.total.totalTokens)} />
          <UsageCell label="总耗时" value={formatDuration(metrics.total.latency.totalMs)} />
          <UsageCell label={`P50 · ${metrics.total.latency.sampleCount} 个样本`} value={formatDuration(metrics.total.latency.p50Ms)} />
          <UsageCell label={`P95 · ${metrics.total.latency.sampleCount} 个样本`} value={formatDuration(metrics.total.latency.p95Ms)} />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="text-xs text-muted-foreground"><tr><th className="pb-2">调用角色</th><th className="pb-2">调用</th><th className="pb-2">Input</th><th className="pb-2">Output</th><th className="pb-2">耗时</th><th className="pb-2">估算成本</th></tr></thead>
            <tbody>
              <UsageRow label="访客 AI" metric={metrics.roles.persona} />
              <UsageRow label="客服 AI" metric={metrics.roles.customerService} />
              <UsageRow label="Judge" metric={metrics.roles.judge} />
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">估算成本（非账单金额）· {metrics.currency} · 价格表 {metrics.priceCatalogVersion}。未知模型显示“暂无法估算”，不会按 0 计算。</p>
      </CardContent>
    </Card>
  );
}

function UsageRow({ label, metric }: { label: string; metric: AggregatedModelMetrics }) {
  return <tr className="border-t"><td className="py-2 font-medium">{label}</td><td>{metric.calls}</td><td>{formatNumber(metric.inputTokens)}</td><td>{formatNumber(metric.outputTokens)}</td><td>{formatDuration(metric.latency.totalMs)}</td><td>{formatCost(metric)}</td></tr>;
}

function UsageCell({ label, value }: { label: string; value: string }) {
  return <div><p className="text-muted-foreground">{label}</p><p className="mt-1 font-medium text-foreground">{value}</p></div>;
}

function formatCost(metric: AggregatedModelMetrics) {
  return metric.cost.status === 'estimated' ? `$${metric.cost.estimatedUsd.toFixed(6)}` : '暂无法估算';
}

function formatDuration(value?: number) {
  if (typeof value !== 'number') return '暂无样本';
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
}

function formatNumber(value: number) { return new Intl.NumberFormat('zh-CN').format(value); }

function Metric({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return <Card><CardContent className="p-5"><p className="text-sm text-muted-foreground">{label}</p><p className={danger ? 'mt-2 text-2xl font-semibold text-destructive' : 'mt-2 text-2xl font-semibold'}>{value}</p></CardContent></Card>;
}

function statusText(status: string) { return ({ queued: '排队中', running: '运行中', completed: '已完成', completed_with_errors: '部分完成', failed: '失败' } as Record<string, string>)[status] || status; }
function terminationText(reason: string) { return ({ goal_completed: '目标完成', handoff: '转人工', critical_rule: '触发严重规则', repeated: '对话重复', max_turns: '达到最大轮数', model_timeout: '模型超时', credential_rejected: 'Key 已失效', judge_parse_failed: 'Judge 格式解析失败', model_call_failed: '模型调用失败' } as Record<string, string>)[reason] || reason; }

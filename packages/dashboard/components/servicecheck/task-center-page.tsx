'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  MessagesSquare,
  Plus,
  WandSparkles,
} from 'lucide-react';
import type { BaselineEvaluation, OptimizationTask, ServiceCheckProject } from '@chanl/eval-sdk';
import { useEvalConfig } from '@/lib/eval-config';
import { PageLayout } from '@/components/shared/page-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';

type CenterKind = 'conversation' | 'evaluation' | 'optimization';
type EvaluationRow = BaselineEvaluation & { project: ServiceCheckProject };
type OptimizationRow = OptimizationTask & { project: ServiceCheckProject };

const COPY = {
  conversation: {
    title: '会话任务',
    description: '查看访客 AI 与客服 AI 的多轮对跑进度、终止原因和公开对话。',
    icon: MessagesSquare,
    action: '创建会话任务',
  },
  evaluation: {
    title: '评估任务',
    description: '对完整对话执行固定规则与 Judge，追踪低分、Critical 和隐藏集汇总。',
    icon: ClipboardCheck,
    action: '创建评估任务',
  },
  optimization: {
    title: '优化任务',
    description: '从失败证据到 Prompt Diff、自动回归和人工采纳，保留完整决策轨迹。',
    icon: WandSparkles,
    action: '创建优化任务',
  },
} as const;

const evaluationStatus: Record<BaselineEvaluation['status'], string> = {
  queued: '排队中',
  running: '运行中',
  completed: '已完成',
  completed_with_errors: '部分完成',
  failed: '失败',
};

const optimizationStatus: Record<OptimizationTask['status'], string> = {
  queued: '排队中',
  optimizing: '正在诊断',
  waiting_pre_review: '等待高风险预审',
  regression_queued: '等待运行',
  regression_running: '正在回归',
  target_gate_failed: '目标验证未通过',
  regression_failed: '回归未完成',
  awaiting_decision: '待人工决策',
  accepted: '已采纳',
  rejected: '已拒绝',
  failed: '失败',
};

export function TaskCenterPage({ kind }: { kind: CenterKind }) {
  const { client } = useEvalConfig();
  const [evaluations, setEvaluations] = useState<EvaluationRow[]>([]);
  const [optimizations, setOptimizations] = useState<OptimizationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const copy = COPY[kind];

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const projects = await client.serviceCheckProjects.list();
      if (kind === 'optimization') {
        const groups = await Promise.all(projects.map(async (project) =>
          (await client.serviceCheckProjects.optimizationTasks(project.id)).map((task) => ({ ...task, project })),
        ));
        setOptimizations(groups.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      } else {
        const groups = await Promise.all(projects.map(async (project) =>
          (await client.serviceCheckProjects.baselineEvaluations(project.id)).map((task) => ({ ...task, project })),
        ));
        setEvaluations(groups.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      }
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '任务加载失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, [client, kind]);

  useEffect(() => { void load(); }, [load]);

  const rows = kind === 'optimization' ? optimizations : evaluations;
  const completed = kind === 'optimization'
    ? optimizations.filter((item) => ['accepted', 'rejected'].includes(item.status)).length
    : evaluations.filter((item) => item.status === 'completed').length;
  const running = kind === 'optimization'
    ? optimizations.filter((item) => ['queued', 'optimizing', 'regression_queued', 'regression_running'].includes(item.status)).length
    : evaluations.filter((item) => ['queued', 'running'].includes(item.status)).length;
  const attention = kind === 'optimization'
    ? optimizations.filter((item) => item.status === 'waiting_pre_review' || item.status === 'target_gate_failed' || item.status === 'regression_failed' || item.status === 'awaiting_decision' || item.status === 'failed').length
    : evaluations.filter((item) => (item.summary?.critical || 0) > 0 || item.status === 'failed').length;

  return (
    <PageLayout
      icon={copy.icon}
      title={copy.title}
      description={copy.description}
      actions={<Button asChild><Link href="/projects"><Plus className="mr-2 h-4 w-4" />{copy.action}</Link></Button>}
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Metric label="任务总数" value={rows.length} />
        <Metric label="已完成" value={completed} />
        <Metric label={kind === 'optimization' ? '待处理' : '运行中 / 需关注'} value={kind === 'optimization' ? attention : running + attention} tone={attention > 0 ? 'warning' : 'normal'} />
      </div>

      <Card className="mt-6 overflow-hidden">
        <CardHeader className="border-b"><CardTitle className="text-lg">{copy.title}</CardTitle></CardHeader>
        <CardContent className="p-0">
          {loading && <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在加载真实任务状态…</div>}
          {error && <div className="p-6 text-sm text-destructive">{error}<Button variant="link" onClick={() => void load()}>重试</Button></div>}
          {!loading && !error && rows.length === 0 && (
            <div className="p-8 text-center text-sm text-muted-foreground">当前工作区还没有此类任务。请先进入项目创建基线。</div>
          )}
          {!loading && !error && kind !== 'optimization' && evaluations.map((item) => (
            <EvaluationTaskRow key={item.id} item={item} kind={kind} />
          ))}
          {!loading && !error && kind === 'optimization' && optimizations.map((item) => (
            <OptimizationTaskRow key={item.id} item={item} />
          ))}
        </CardContent>
      </Card>
    </PageLayout>
  );
}

function Metric({ label, value, tone = 'normal' }: { label: string; value: number; tone?: 'normal' | 'warning' }) {
  return <Card><CardContent className="p-5"><p className="text-sm text-muted-foreground">{label}</p><p className={tone === 'warning' ? 'mt-2 text-3xl font-semibold text-amber-600' : 'mt-2 text-3xl font-semibold'}>{value}</p></CardContent></Card>;
}

function EvaluationTaskRow({ item, kind }: { item: EvaluationRow; kind: 'conversation' | 'evaluation' }) {
  const summary = item.summary;
  const progress = summary?.total ? Math.round((summary.completed / summary.total) * 100) : item.status === 'completed' ? 100 : 0;
  const href = `/${kind}-tasks/${item.projectId}/${item.id}`;
  return (
    <Link href={href} className="grid gap-4 border-b p-5 transition-colors last:border-b-0 hover:bg-muted/40 md:grid-cols-[1fr_auto]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{item.kind === 'baseline' ? '基线' : '回归'} · {item.project.name}</p>
          <Badge variant={item.status === 'failed' ? 'destructive' : 'secondary'}>{evaluationStatus[item.status]}</Badge>
          {item.isDemo && <Badge variant="outline">演示数据 · 未调用真实模型</Badge>}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">任务 {item.id.slice(-10)} · 测试集 {item.testSetVersion}</p>
        <Progress value={progress} className="mt-4 h-2" />
        <p className="mt-2 text-xs text-muted-foreground">{summary ? `${summary.completed}/${summary.total} · 通过 ${summary.passed} · Critical ${summary.critical}` : '等待任务产生结果'} </p>
      </div>
      <div className="flex items-center gap-5 text-sm">
        {summary && <span className="font-medium">通过率 {Math.round(summary.passRate)}%</span>}
        <ArrowRight className="h-4 w-4 text-muted-foreground" />
      </div>
    </Link>
  );
}

function OptimizationTaskRow({ item }: { item: OptimizationRow }) {
  return (
    <Link href={`/optimization-tasks/${item.projectId}/${item.id}`} className="grid gap-4 border-b p-5 transition-colors last:border-b-0 hover:bg-muted/40 md:grid-cols-[1fr_auto]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">Prompt 优化 · {item.project.name}</p>
          <Badge variant={item.status === 'failed' ? 'destructive' : 'secondary'}>{optimizationStatus[item.status]}</Badge>
          {item.isDemo && <Badge variant="outline">演示数据 · 未调用真实模型</Badge>}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">任务 {item.id.slice(-10)} · {item.changeSummary || '等待 Agent 生成候选 Prompt'}</p>
        {item.report && <p className="mt-3 text-sm">Fixed {item.report.counts.fixed} · Regression {item.report.counts.regression} · Critical {item.report.counts.critical}</p>}
      </div>
      <div className="flex items-center gap-4">
        {item.status === 'awaiting_decision' ? <AlertTriangle className="h-5 w-5 text-amber-600" /> : <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
        <ArrowRight className="h-4 w-4 text-muted-foreground" />
      </div>
    </Link>
  );
}

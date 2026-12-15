'use client';

import { useCallback, useEffect, useState } from 'react';
import { ClipboardPen, Download, Loader2, Play, Square } from 'lucide-react';
import { toast } from 'sonner';
import type { ServiceCheckProject, UserTestSession } from '@chanl/eval-sdk';
import { useEvalConfig } from '@/lib/eval-config';
import { PageLayout } from '@/components/shared/page-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const ACTIONS = [
  ['viewed_demo', '查看演示项目'], ['configured_key', '配置临时模型 Key'], ['created_project', '新建项目'],
  ['uploaded_knowledge', '上传知识库'], ['viewed_failure', '查看失败证据'],
] as const;
const AUTOMATIC_ACTIONS = [
  ['ran_baseline', '运行基线评测'], ['generated_candidate', '生成候选 Prompt'],
  ['edited_diff', '人工编辑 Diff'], ['ran_regression', '真实回归完成'], ['made_decision', '完成采纳/拒绝'],
] as const;

export default function UserTestsPage() {
  const { client } = useEvalConfig();
  const [rows, setRows] = useState<UserTestSession[]>([]);
  const [projects, setProjects] = useState<ServiceCheckProject[]>([]);
  const [participantCode, setParticipantCode] = useState('P-001');
  const [projectId, setProjectId] = useState('');
  const [current, setCurrent] = useState<UserTestSession | null>(null);
  const [decision, setDecision] = useState<'accepted' | 'rejected' | 'undecided'>('undecided');
  const [feedback, setFeedback] = useState('');
  const [taskSucceeded, setTaskSucceeded] = useState(true);
  const [hardestStep, setHardestStep] = useState('');
  const [usabilityScore, setUsabilityScore] = useState(4);
  const [observerNotes, setObserverNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextRows, nextProjects] = await Promise.all([
        client.serviceCheckUserTests.list(), client.serviceCheckProjects.list(),
      ]);
      setRows(nextRows);
      setCurrent((value) => value ?? nextRows.find((row) => !row.taskEndedAt) ?? null);
      const realProjects = nextProjects.filter((project) => !project.isDemo);
      setProjects(realProjects);
      setProjectId((value) => value || realProjects[0]?.id || '');
    }
    catch (cause: unknown) { toast.error(cause instanceof Error ? cause.message : '用户测试记录加载失败'); }
  }, [client]);
  useEffect(() => { void load(); }, [load]);

  async function start() {
    setBusy(true);
    try { const row = await client.serviceCheckUserTests.start(participantCode, projectId); setCurrent(row); await load(); toast.success('匿名用户测试已开始并绑定真实项目'); }
    catch (cause: unknown) { toast.error(cause instanceof Error ? cause.message : '开始失败'); }
    finally { setBusy(false); }
  }

  async function action(code: string) {
    if (!current) return;
    try { const next = await client.serviceCheckUserTests.addAction(current.id, code); setCurrent(next); await load(); }
    catch (cause: unknown) { toast.error(cause instanceof Error ? cause.message : '记录操作失败'); }
  }

  async function finish() {
    if (!current) return;
    setBusy(true);
    try {
      await client.serviceCheckUserTests.finish(current.id, { finalDecision: decision, feedback, taskSucceeded, hardestStep, usabilityScore, observerNotes });
      setCurrent(null); setFeedback(''); setHardestStep(''); setObserverNotes(''); await load(); toast.success('本次用户测试已结束');
    }
    catch (cause: unknown) { toast.error(cause instanceof Error ? cause.message : '结束测试失败'); }
    finally { setBusy(false); }
  }

  async function download(format: 'csv' | 'json') {
    try {
      const exported = await client.serviceCheckUserTests.export(format);
      const url = URL.createObjectURL(new Blob([exported.body], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = exported.filename; anchor.click(); URL.revokeObjectURL(url);
    } catch (cause: unknown) { toast.error(cause instanceof Error ? cause.message : '导出失败'); }
  }

  return (
    <PageLayout icon={ClipboardPen} title="本地用户测试" description="只记录匿名编号和产品操作，不收集姓名、邮箱、手机号或模型 Key。" actions={<><Button variant="outline" onClick={() => download('csv')}><Download />CSV</Button><Button variant="outline" onClick={() => download('json')}><Download />JSON</Button></>}>
      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>{current ? `进行中：${current.participantCode}` : '开始一次测试'}</CardTitle><CardDescription>建议每位受试者使用 P-001、P-002 等匿名编号。</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            {!current ? <div className="grid gap-3 md:grid-cols-[240px_1fr_auto]"><Input value={participantCode} onChange={(event) => setParticipantCode(event.target.value.toUpperCase())} placeholder="P-001" /><select className="h-9 rounded-md border bg-background px-3 text-sm" value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="绑定项目"><option value="">选择真实项目</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select><Button onClick={start} disabled={busy || !projectId}>{busy ? <Loader2 className="animate-spin" /> : <Play />}开始计时</Button></div>
              : <>
                <div className="rounded-lg border bg-muted/30 p-4 text-sm">
                  已绑定项目 <code>{current.projectId}</code>。基线、候选、Diff、回归和最终决定由真实业务事件自动记录，不能手工勾选。
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {ACTIONS.map(([code, label]) => {
                    const done = current.actions.some((item) => item.code === code);
                    return <Button key={code} variant={done ? 'secondary' : 'outline'} onClick={() => action(code)} disabled={done}>{done ? '已记录：' : ''}{label}</Button>;
                  })}
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {AUTOMATIC_ACTIONS.map(([code, label]) => {
                    const done = current.actions.some((item) => item.code === code);
                    return <div key={code} className={`rounded-md border px-3 py-2 text-sm ${done ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'text-muted-foreground'}`}>{done ? '已自动记录：' : '等待业务事件：'}{label}</div>;
                  })}
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                  <select className="h-9 rounded-md border bg-background px-3 text-sm" value={decision} onChange={(event) => setDecision(event.target.value as typeof decision)} aria-label="最终决定"><option value="undecided">暂不决定</option><option value="accepted">采纳候选</option><option value="rejected">拒绝候选</option></select>
                  <select className="h-9 rounded-md border bg-background px-3 text-sm" value={taskSucceeded ? 'yes' : 'no'} onChange={(event) => setTaskSucceeded(event.target.value === 'yes')} aria-label="任务是否成功"><option value="yes">任务成功</option><option value="no">任务未成功</option></select>
                  <select className="h-9 rounded-md border bg-background px-3 text-sm" value={usabilityScore} onChange={(event) => setUsabilityScore(Number(event.target.value))} aria-label="易用度评分">{[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>易用度 {score}/5</option>)}</select>
                </div>
                <Input value={hardestStep} onChange={(event) => setHardestStep(event.target.value)} placeholder="最困难的步骤（必填）" maxLength={500} />
                <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="受试者反馈（可选）" maxLength={2000} />
                <Textarea value={observerNotes} onChange={(event) => setObserverNotes(event.target.value)} placeholder="观察者备注（可选）" maxLength={1000} />
                <Button variant="destructive" onClick={finish} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Square />}结束测试</Button>
              </>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>历史记录</CardTitle><CardDescription>导出文件不包含 workspace_id、API Key 或隐藏案例原文。</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {rows.length === 0 ? <p className="text-sm text-muted-foreground">还没有用户测试记录。</p> : rows.map((row) => <div key={row.id} className="rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium">{row.participantCode}</p><p className="text-xs text-muted-foreground mt-1">{new Date(row.taskStartedAt).toLocaleString()} · {row.durationSeconds == null ? '进行中' : `${row.durationSeconds} 秒`} · 项目 {row.projectId.slice(-8)}</p>{row.outcomeMetrics && <p className="text-xs mt-2">Fixed {row.outcomeMetrics.fixedCount} · Regression {row.outcomeMetrics.regressionCount} · 基线 {row.outcomeMetrics.baselinePassRate ?? '-'}% → 候选 {row.outcomeMetrics.candidatePassRate ?? '-'}%</p>}</div><div className="flex flex-wrap gap-2"><Badge variant="outline">{row.actions.length} 个关键操作</Badge>{row.editedDiff && <Badge>编辑过 Diff</Badge>}{row.completedRegression && <Badge variant="secondary">完成回归</Badge>}<Badge variant="outline">{row.finalDecision === 'accepted' ? '已采纳' : row.finalDecision === 'rejected' ? '已拒绝' : '未决定'}</Badge>{row.usabilityScore && <Badge variant="outline">易用度 {row.usabilityScore}/5</Badge>}</div></div>)}
          </CardContent>
        </Card>
      </div>
    </PageLayout>
  );
}

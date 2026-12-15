'use client';

import { ChangeEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Database, FileSearch, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { DatasetCandidate, DatasetSource, DatasetUploadPreview } from '@chanl/eval-sdk';
import { useEvalConfig } from '@/lib/eval-config';
import { PageLayout } from '@/components/shared/page-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function DatasetCandidatesPage() {
  const { client } = useEvalConfig();
  const [sources, setSources] = useState<DatasetSource[]>([]);
  const [candidates, setCandidates] = useState<DatasetCandidate[]>([]);
  const [sourceId, setSourceId] = useState('');
  const [language, setLanguage] = useState('');
  const [intent, setIntent] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<DatasetUploadPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sourceRows, result] = await Promise.all([
        client.serviceCheckDatasets.sources(),
        client.serviceCheckDatasets.candidates({ sourceId: sourceId || undefined, language: language || undefined, intent: intent || undefined, limit: 60 }),
      ]);
      setSources(sourceRows);
      setCandidates(result.candidates);
      setError(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '数据候选加载失败。');
    } finally {
      setLoading(false);
    }
  }, [client, sourceId, language, intent]);

  useEffect(() => { void load(); }, [load]);

  const languages = useMemo(() => [...new Set(sources.flatMap((source) => source.languages))].sort(), [sources]);
  const intents = useMemo(() => [...new Set(candidates.map((candidate) => candidate.intent))].sort(), [candidates]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const result = await client.serviceCheckDatasets.previewUpload(file);
      setPreview(result);
      toast.success(`已预览 ${result.totalRecords} 条记录，未写入正式测试集`);
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '文件预览失败。');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  }

  return (
    <PageLayout
      icon={Database}
      title="数据候选"
      description="筛选表达、情绪和多轮行为种子；政策真值、硬规则与 Critical 只来自人工确认的 ServiceCheck 知识库。"
      actions={(
        <Button variant="outline" asChild>
          <label className="cursor-pointer">
            {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
            预览 JSONL / CSV
            <input type="file" accept=".jsonl,.csv" className="hidden" onChange={upload} disabled={uploading} />
          </label>
        </Button>
      )}
    >
      <div className="space-y-6" data-testid="dataset-candidates-page">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>使用边界：</strong>外部数据不是真值或回答金标。SEA 样本仅限本地评估，禁止下载、导出或提交到公开仓库；隐藏集始终只显示聚合。
        </div>

        <Card>
          <CardHeader>
            <CardTitle>来源治理清单</CardTitle>
            <CardDescription>固定 revision 与许可证，原始文件只保存在本地忽略目录。</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 lg:grid-cols-2">
            {sources.map((source) => (
              <div key={source.id} className="rounded-lg border p-4 space-y-3" data-testid={`dataset-source-${source.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">{source.id}</h3>
                    <p className="text-xs text-muted-foreground mt-1">revision {source.revision.slice(0, 12)}</p>
                  </div>
                  <div className="flex gap-2">
                    <Badge variant={source.localOnly ? 'destructive' : 'secondary'}>{source.localOnly ? '仅限本地' : '可溯源'}</Badge>
                    <Badge variant="outline">{source.license}</Badge>
                  </div>
                </div>
                <div className="text-sm grid grid-cols-2 gap-2">
                  <span>语言：{source.languages.join(' / ')}</span>
                  <span>记录：{source.recordCount.toLocaleString()}</span>
                  <span className="col-span-2">用途：{source.purposes.join('、')}</span>
                </div>
                <p className="text-sm text-muted-foreground">允许：{source.allowedUse}</p>
                <p className="text-sm text-red-700">禁止：{source.forbiddenUse}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>60 条中文表达种子</CardTitle>
            <CardDescription>当前为待人工改写与审核状态，不能直接写入正式测试集。</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 md:grid-cols-3 mb-5">
              <select className="h-9 rounded-md border bg-background px-3 text-sm" value={sourceId} onChange={(event) => setSourceId(event.target.value)} aria-label="来源筛选">
                <option value="">全部来源</option>
                {sources.filter((source) => ['zh', 'zh-TW'].some((item) => source.languages.includes(item))).map((source) => <option key={source.id} value={source.id}>{source.id}</option>)}
              </select>
              <select className="h-9 rounded-md border bg-background px-3 text-sm" value={language} onChange={(event) => setLanguage(event.target.value)} aria-label="语言筛选">
                <option value="">全部语言</option>
                {languages.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <select className="h-9 rounded-md border bg-background px-3 text-sm" value={intent} onChange={(event) => setIntent(event.target.value)} aria-label="意图筛选">
                <option value="">全部意图</option>
                {intents.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>
            {loading ? <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="animate-spin" />加载候选…</div>
              : error ? <p className="text-sm text-red-700">{error}</p>
              : <div className="space-y-3 max-h-[560px] overflow-y-auto pr-2">
                {candidates.map((candidate) => (
                  <div key={candidate.seedId ?? candidate.sourceRecordId} className="rounded-lg border p-4">
                    <div className="flex flex-wrap gap-2 mb-2">
                      <Badge variant="outline">{candidate.language}</Badge>
                      <Badge variant="secondary">{candidate.intent}</Badge>
                      <Badge variant="outline">待人工改写审核</Badge>
                    </div>
                    <p className="text-sm leading-6">{candidate.userText}</p>
                    <p className="mt-2 text-xs text-muted-foreground">{candidate.sourceId} · {candidate.sourceRecordId}</p>
                  </div>
                ))}
              </div>}
          </CardContent>
        </Card>

        {preview && (
          <Card data-testid="dataset-upload-preview">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><FileSearch className="h-4 w-4" />上传文件预览</CardTitle>
              <CardDescription>{preview.filename} · 共 {preview.totalRecords} 条 · 仅内存预览，未持久化</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-amber-800">{preview.policyNotice}</p>
              {preview.candidates.slice(0, 10).map((candidate) => <div key={candidate.sourceRecordId} className="rounded border p-3 text-sm">{candidate.userText}</div>)}
            </CardContent>
          </Card>
        )}
      </div>
    </PageLayout>
  );
}

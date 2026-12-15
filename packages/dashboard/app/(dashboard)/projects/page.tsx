'use client';

import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FolderKanban, GitBranch, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { ServiceCheckProject, ServiceCheckProvider } from '@chanl/eval-sdk';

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
import { getDefaultModel, MODEL_OPTIONS } from '@/lib/model-options';

const DEFAULT_PROMPT = '你是中文电商客服。请严格依据知识库回答；不确定时说明需要查询，禁止编造订单状态或越权承诺。';
const PROVIDERS: Array<{ value: ServiceCheckProvider; label: string }> = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic Claude' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'dashscope-cn', label: '阿里云百炼 Qwen（中国大陆）' },
  { value: 'dashscope-intl', label: '阿里云百炼 Qwen（国际）' },
];

function providerLabel(provider: ServiceCheckProvider): string {
  return PROVIDERS.find((item) => item.value === provider)?.label || provider;
}

export default function ProjectsPage() {
  const { client } = useEvalConfig();
  const router = useRouter();
  const [projects, setProjects] = useState<ServiceCheckProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [knowledge, setKnowledge] = useState('# 商家售后政策\n\n请在这里粘贴退款、退换货、物流、补偿和转人工政策。');
  const [knowledgeSourceName, setKnowledgeSourceName] = useState('用户粘贴知识库.md');
  const [knowledgeMimeType, setKnowledgeMimeType] = useState<'text/plain' | 'text/markdown' | 'application/pdf'>('text/markdown');
  const [knowledgeMeta, setKnowledgeMeta] = useState<{ charCount: number; originalCharCount: number; pageCount?: number; storageTruncated: boolean; storageNotice: string; willTruncateForInjection: boolean } | null>(null);
  const [uploadingKnowledge, setUploadingKnowledge] = useState(false);
  const [provider, setProvider] = useState<ServiceCheckProvider>('openai');
  const [model, setModel] = useState(getDefaultModel('openai'));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProjects(await client.serviceCheckProjects.list());
      setError(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '项目加载失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !prompt.trim() || !knowledge.trim()) {
      toast.error('项目名称、Prompt 和知识库内容均不能为空');
      return;
    }
    setSaving(true);
    try {
      const result = await client.serviceCheckProjects.create({
        name: name.trim(),
        description: description.trim(),
        prompt,
        knowledgeContent: knowledge,
        knowledgeSourceName,
        knowledgeMimeType,
        knowledgeOriginalCharCount: knowledgeMeta?.originalCharCount,
        provider,
        model,
      });
      toast.success('项目已创建，Prompt 与知识库已冻结为第 1 版');
      setOpen(false);
      router.push(`/projects/${result.project.id}`);
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '项目创建失败');
    } finally {
      setSaving(false);
    }
  }

  async function parseKnowledgeFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingKnowledge(true);
    try {
      const parsed = await client.serviceCheckProjects.parseKnowledgeFile(file);
      setKnowledge(parsed.content);
      setKnowledgeSourceName(parsed.sourceName);
      setKnowledgeMimeType(parsed.mimeType);
      setKnowledgeMeta({
        charCount: parsed.charCount,
        originalCharCount: parsed.originalCharCount,
        pageCount: parsed.pageCount,
        storageTruncated: parsed.storageTruncated,
        storageNotice: parsed.storageNotice,
        willTruncateForInjection: parsed.willTruncateForInjection,
      });
      toast.success(`已解析 ${parsed.sourceName}，将保存 ${parsed.charCount.toLocaleString()} 字符`);
    } catch (cause: unknown) {
      toast.error(cause instanceof Error ? cause.message : '知识库文件解析失败');
    } finally {
      setUploadingKnowledge(false);
      event.target.value = '';
    }
  }

  return (
    <PageLayout
      icon={FolderKanban}
      title="项目"
      description="管理客服 Prompt、知识库及后续评测版本。每个版本创建后不可覆盖。"
      actions={
        <Button onClick={() => setOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />新建项目
        </Button>
      }
    >
      {error && (
        <Card className="border-destructive/40">
          <CardContent className="py-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      )}
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />正在加载项目…
        </div>
      ) : projects.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="font-medium">当前工作区还没有项目</p>
            <p className="mt-1 text-sm text-muted-foreground">点击“新建项目”开始创建客服评测实验。</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => (
            <Link key={project.id} href={`/projects/${project.id}`}>
              <Card className="h-full transition-shadow hover:shadow-md">
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle className="text-base">{project.name}</CardTitle>
                    {project.isDemo && <Badge variant="secondary">演示项目 · 无需 Key</Badge>}
                  </div>
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {project.description || '暂无项目说明'}
                  </p>
                </CardHeader>
                <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{providerLabel(project.modelConfig.provider)} · {project.modelConfig.model}</span>
                  <span className="flex items-center gap-1"><GitBranch className="h-3.5 w-3.5" />查看版本</span>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <form onSubmit={create}>
            <DialogHeader>
              <DialogTitle>新建电商客服项目</DialogTitle>
              <DialogDescription>
                创建时会冻结 Prompt、知识库和模型配置快照，后续编辑将生成新版本。
              </DialogDescription>
            </DialogHeader>
            <div className="my-5 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="project-name">项目名称</Label>
                <Input id="project-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-description">项目说明</Label>
                <Input id="project-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="project-provider">模型供应商</Label>
                  <select
                    id="project-provider"
                    value={provider}
                    onChange={(event) => {
                      const next = event.target.value as ServiceCheckProvider;
                      setProvider(next);
                      setModel(getDefaultModel(next));
                    }}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {PROVIDERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="project-model">模型</Label>
                  <select
                    id="project-model"
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {(MODEL_OPTIONS[provider] || []).map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">只连接系统固定的官方地址；创建后配置写入不可变版本快照。</p>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-prompt">客服 System Prompt</Label>
                <Textarea id="project-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} className="min-h-40 font-mono" />
                <p className="text-xs text-muted-foreground">最多 30,000 字符。</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-knowledge">知识库 / 商家政策</Label>
                <div className="rounded-md border border-dashed p-3">
                  <Label htmlFor="project-knowledge-file" className="cursor-pointer text-sm font-medium">
                    {uploadingKnowledge ? '正在解析文件…' : '上传 TXT、Markdown 或 PDF'}
                  </Label>
                  <Input
                    id="project-knowledge-file"
                    type="file"
                    accept=".txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf"
                    className="mt-2"
                    disabled={uploadingKnowledge}
                    onChange={parseKnowledgeFile}
                  />
                  <p className="mt-2 text-xs text-muted-foreground">单文件最大 2 MB，解析后文本最多 50,000 字符；PDF 必须包含可复制文本。</p>
                </div>
                {knowledgeMeta && (
                  <div className={knowledgeMeta.willTruncateForInjection || knowledgeMeta.storageTruncated ? 'rounded-md bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300' : 'rounded-md bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300'}>
                    已解析 {knowledgeSourceName}{knowledgeMeta.pageCount ? ` · ${knowledgeMeta.pageCount} 页` : ''} · {knowledgeMeta.charCount.toLocaleString()} 字符。
                    {knowledgeMeta.storageTruncated ? ` ${knowledgeMeta.storageNotice}` : ''}
                    {knowledgeMeta.willTruncateForInjection
                      ? ' 单次评测只会注入前 20,000 字符，创建后项目页将持续显示截断提示。'
                      : ' 当前内容可全部注入模型上下文。'}
                  </div>
                )}
                <Textarea id="project-knowledge" value={knowledge} onChange={(e) => setKnowledge(e.target.value)} className="min-h-48 font-mono" />
                <p className="text-xs text-muted-foreground">
                  最多保存 50,000 字符；单次模型调用只注入前 20,000 字符，超出时项目页会明确提示。
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>取消</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}创建并冻结第 1 版
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}


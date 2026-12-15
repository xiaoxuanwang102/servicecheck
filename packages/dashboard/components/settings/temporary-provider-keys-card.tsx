'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Trash2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import type { ServiceCheckProvider, TemporaryCredentialStatus } from '@chanl/eval-sdk';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useEvalConfig } from '@/lib/eval-config';

const PROVIDERS = [
  { id: 'openai', label: 'OpenAI', placeholder: 'sk-...' },
  { id: 'anthropic', label: 'Anthropic Claude', placeholder: 'sk-ant-...' },
  { id: 'deepseek', label: 'DeepSeek', placeholder: '输入 DeepSeek API Key' },
  { id: 'dashscope-cn', label: '阿里云百炼 Qwen（中国大陆）', placeholder: '输入北京地域 API Key' },
  { id: 'dashscope-intl', label: '阿里云百炼 Qwen（国际）', placeholder: '输入国际地域 API Key' },
] as const;

function remaining(seconds?: number): string {
  if (!seconds || seconds <= 0) return '即将过期';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.max(1, Math.ceil((seconds % 3600) / 60));
  return hours > 0 ? `${hours} 小时 ${minutes} 分钟` : `${minutes} 分钟`;
}

export function TemporaryProviderKeysCard() {
  const { client } = useEvalConfig();
  const [statuses, setStatuses] = useState<Record<string, TemporaryCredentialStatus>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const values = await client.temporaryCredentials.list();
      setStatuses(Object.fromEntries(values.map((value) => [value.provider, value])));
      setLoadError(null);
    } catch (error: unknown) {
      setLoadError(error instanceof Error ? error.message : '无法读取临时凭证状态');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  async function testAndStore(provider: ServiceCheckProvider) {
    const apiKey = drafts[provider]?.trim();
    if (!apiKey) {
      toast.error('请先填写 API Key');
      return;
    }
    setBusy(provider);
    try {
      const status = await client.temporaryCredentials.testAndStore(provider, apiKey);
      setStatuses((current) => ({ ...current, [provider]: status }));
      toast.success('连接测试通过，已临时保存 2 小时');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : '连接测试失败');
    } finally {
      // Do not retain plaintext credentials in React state after a request attempt.
      setDrafts((current) => ({ ...current, [provider]: '' }));
      setBusy(null);
    }
  }

  async function clear(provider: ServiceCheckProvider) {
    setBusy(provider);
    try {
      await client.temporaryCredentials.clear(provider);
      setStatuses((current) => ({
        ...current,
        [provider]: { provider, configured: false },
      }));
      toast.success('临时 API Key 已清除');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : '清除失败');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base font-medium">模型 API Key</CardTitle>
        <p className="text-sm text-muted-foreground">
          Key 仅在连接测试通过后加密保存在 Redis，默认两小时后自动删除。页面不会读取或显示完整 Key。
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {loadError && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/5 p-3">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <p className="text-sm text-destructive">{loadError}</p>
          </div>
        )}

        {PROVIDERS.map((provider) => {
          const status = statuses[provider.id];
          const working = busy === provider.id;
          return (
            <div key={provider.id} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`temporary-key-${provider.id}`}>{provider.label} API Key</Label>
                {status?.configured ? (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                    已配置（末四位 {status.last4}），剩余 {remaining(status.expiresInSeconds)}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">未配置</span>
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  id={`temporary-key-${provider.id}`}
                  type="password"
                  value={drafts[provider.id] ?? ''}
                  onChange={(event) =>
                    setDrafts((current) => ({ ...current, [provider.id]: event.target.value }))
                  }
                  placeholder={status?.configured ? '输入新 Key 以替换当前租约' : provider.placeholder}
                  autoComplete="off"
                  disabled={loading || working}
                />
                <Button
                  type="button"
                  onClick={() => testAndStore(provider.id)}
                  disabled={loading || working || !drafts[provider.id]?.trim()}
                >
                  {working ? <Loader2 className="h-4 w-4 animate-spin" /> : '测试并保存'}
                </Button>
                {status?.configured && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={`清除 ${provider.label} API Key`}
                    onClick={() => clear(provider.id)}
                    disabled={working}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          );
        })}

        <p className="text-xs text-muted-foreground">
          请求只会发往所选供应商的官方服务。中国大陆与国际地域的百炼 Key 相互隔离，不会自动跨区发送。
          清除浏览器 Cookie、Redis 重启或租约到期后需要重新填写。请勿在聊天、URL 或项目文件中粘贴 Key。
        </p>
      </CardContent>
    </Card>
  );
}


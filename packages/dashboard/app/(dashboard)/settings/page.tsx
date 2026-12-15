'use client';

import { useState } from 'react';
import { CheckCircle, ExternalLink, Loader2, Settings, XCircle } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageLayout } from '@/components/shared/page-layout';
import { LlmConfigCard } from '@/components/settings/llm-config-card';
import { ProviderKeysCard } from '@/components/settings/provider-keys-card';
import { TemporaryProviderKeysCard } from '@/components/settings/temporary-provider-keys-card';
import { useEvalConfig } from '@/lib/eval-config';
import { EvalClient } from '@chanl/eval-sdk';

export default function SettingsPage() {
  const {
    baseUrl, setBaseUrl,
    apiKey, setApiKey,
    adapterType, setAdapterType,
    agentModel, setAgentModel,
    agentBaseUrl, setAgentBaseUrl,
    simModel, setSimModel,
    room, servicecheck,
  } = useEvalConfig();
  const cloud = room.cloud;

  const [isTesting, setIsTesting] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'success' | 'error'>('idle');

  async function testConnection() {
    setIsTesting(true);
    setConnectionStatus('idle');
    try {
      const c = new EvalClient({ baseUrl, apiKey });
      const h = await c.health();
      setConnectionStatus('success');
      toast.success(`Connected: ${h.status} (v${h.version})`);
    } catch (e: unknown) {
      setConnectionStatus('error');
      toast.error(e instanceof Error ? e.message : 'Connection failed');
    } finally {
      setIsTesting(false);
    }
  }

  const docsUrl = `${baseUrl.replace(/\/api\/v1$/, '').replace(/\/$/, '')}/api/docs`;

  return (
    <PageLayout
      icon={Settings}
      title={servicecheck ? '模型设置' : 'Settings'}
      description={servicecheck ? '配置运行客服评测所需的临时模型凭证' : 'Configure your eval server connection and LLM credentials'}
    >
      <div className="space-y-6 max-w-2xl">
        {servicecheck && (
          <Card className="border-blue-500/30 bg-blue-500/5">
            <CardContent className="py-4 text-sm text-muted-foreground">
              这是作品集公开体验。请使用个人测试 Key，且不要上传真实客户资料、生产订单或敏感知识库。
              Key 通过连接测试后仅加密临存两小时，到期或服务重启后请重新配置。
            </CardContent>
          </Card>
        )}
        {cloud && (
          <Card data-testid="room-settings-note">
            <CardContent className="py-4 text-sm text-muted-foreground">
              You are in a workshop room. Your eval server and the model key are set up by the
              facilitator, so they are not shown here.
            </CardContent>
          </Card>
        )}

        {/* Server Connection */}
        {!cloud && !servicecheck && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-medium">Eval Server</CardTitle>
            <p className="text-sm text-muted-foreground">
              The chanl-eval server that stores scenarios, personas, and test results.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="baseUrl">Server URL</Label>
              <Input
                id="baseUrl"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://localhost:18005/api/v1"
                autoComplete="off"
                data-testid="server-url"
              />
              <p className="text-[11px] text-muted-foreground">
                Full API base URL including /api/v1 suffix.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="apiKey">
                Server API Key <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              <Input
                id="apiKey"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Leave empty for local development"
                autoComplete="off"
                data-testid="api-key"
              />
              <p className="text-[11px] text-muted-foreground">
                Only needed when CHANL_EVAL_REQUIRE_API_KEY is enabled on the server.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={testConnection}
                disabled={isTesting}
                data-testid="test-connection"
              >
                {isTesting ? (
                  <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />Testing...</>
                ) : (
                  'Test Connection'
                )}
              </Button>
              {connectionStatus === 'success' && (
                <span className="flex items-center gap-1.5 text-sm text-success">
                  <CheckCircle className="h-4 w-4" />Connected
                </span>
              )}
              {connectionStatus === 'error' && (
                <span className="flex items-center gap-1.5 text-sm text-destructive">
                  <XCircle className="h-4 w-4" />Failed
                </span>
              )}
            </div>
          </CardContent>
        </Card>
        )}

        {/* LLM provider keys — stored server-side, used by every run */}
        {!cloud && (servicecheck ? <TemporaryProviderKeysCard /> : <ProviderKeysCard />)}

        {/* Agent Under Test */}
        {!servicecheck && <LlmConfigCard
          title="Agent Under Test"
          description="The LLM being evaluated. Model and provider are saved per Prompt; the API key comes from the provider keys above."
          provider={adapterType}
          onProviderChange={setAdapterType}
          showProvider
          allowCustomProvider={!servicecheck}
          model={agentModel}
          onModelChange={setAgentModel}
          modelHint="The exact model your agent runs in production. Select a preset or type any model ID."
          baseUrl={agentBaseUrl}
          onBaseUrlChange={setAgentBaseUrl}
          showBaseUrl={!cloud && !servicecheck}
          baseUrlPlaceholder={adapterType === 'http' ? 'https://your-agent.com/chat' : 'Leave empty for default provider URL'}
          baseUrlHint={adapterType === 'http'
            ? 'Required — your agent\'s chat endpoint.'
            : 'Override for OpenAI-compatible endpoints (Ollama, Together, vLLM, Azure, etc.).'}
        />}

        {/* Simulation LLM */}
        {!servicecheck && <LlmConfigCard
          title="Simulation LLM"
          description="Powers persona dialogue generation and scorecard evaluation (LLM judge). Separate from the agent so you can use a fast, cheap model."
          showProvider={false}
          model={simModel}
          onModelChange={setSimModel}
          modelPlaceholder="gpt-4o-mini"
          modelHint="gpt-4o-mini recommended — fast and cheap. Used for persona utterances and scorecard criteria evaluation. Set its host under provider keys above."
        />}

        {/* API Docs */}
        {!cloud && !servicecheck && (
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-sm font-medium">API Documentation</p>
              <p className="text-xs text-muted-foreground">Swagger UI for the eval server REST API</p>
            </div>
            <Button asChild variant="outline" size="sm">
              <a href={docsUrl} target="_blank" rel="noreferrer">
                Open Docs
                <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
              </a>
            </Button>
          </CardContent>
        </Card>
        )}
      </div>
    </PageLayout>
  );
}

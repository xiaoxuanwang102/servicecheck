import { AgentAdapterConfig } from './agent-adapter.interface';
import { OpenAIAdapter } from './openai.adapter';

/**
 * OpenAI-compatible adapters with server-owned hosts. A caller-provided
 * endpoint is deliberately ignored so an API key can never be redirected to
 * an arbitrary URL.
 */
abstract class FixedEndpointOpenAIAdapter extends OpenAIAdapter {
  abstract override readonly name: string;
  abstract override readonly type: string;

  protected abstract readonly endpoint: string;
  protected abstract readonly defaultModel: string;
  protected readonly omitTemperature: boolean = false;

  override async connect(config: AgentAdapterConfig): Promise<void> {
    await super.connect({
      ...config,
      model: config.model || this.defaultModel,
      endpoint: this.endpoint,
      omitTemperature: this.omitTemperature,
    });
  }
}

export class DeepSeekAdapter extends FixedEndpointOpenAIAdapter {
  readonly name = 'DeepSeek';
  readonly type = 'deepseek';
  protected readonly endpoint = 'https://api.deepseek.com/chat/completions';
  protected readonly defaultModel = 'deepseek-flash';
  protected override readonly omitTemperature = true;
}

export class DashScopeCnAdapter extends FixedEndpointOpenAIAdapter {
  readonly name = '阿里云百炼 Qwen（中国大陆）';
  readonly type = 'dashscope-cn';
  protected readonly endpoint =
    'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
  protected readonly defaultModel = 'qwen-plus';
}

export class DashScopeIntlAdapter extends FixedEndpointOpenAIAdapter {
  readonly name = '阿里云百炼 Qwen（国际）';
  readonly type = 'dashscope-intl';
  protected readonly endpoint =
    'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions';
  protected readonly defaultModel = 'qwen-plus';
}

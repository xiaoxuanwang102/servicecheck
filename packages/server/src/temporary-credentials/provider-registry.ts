import type { CredentialProvider } from './credential.types';

export type EndpointProfile =
  | 'openai-official'
  | 'anthropic-official'
  | 'deepseek-official'
  | 'dashscope-cn-official'
  | 'dashscope-intl-official';

export interface ServiceCheckProviderConfig {
  id: CredentialProvider;
  label: string;
  endpointProfile: EndpointProfile;
  verificationUrl: string;
  models: readonly string[];
  defaultModel: string;
  supportsTemperature: boolean;
}

export const SERVICECHECK_PROVIDER_CONFIGS: Record<
  CredentialProvider,
  ServiceCheckProviderConfig
> = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    endpointProfile: 'openai-official',
    verificationUrl: 'https://api.openai.com/v1/models',
    models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano', 'gpt-4o', 'gpt-4o-mini', 'o4-mini', 'o3-mini'],
    defaultModel: 'gpt-4o-mini',
    supportsTemperature: true,
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    endpointProfile: 'anthropic-official',
    verificationUrl: 'https://api.anthropic.com/v1/models?limit=1',
    models: [
      'claude-sonnet-5',
      'claude-sonnet-4-6',
      'claude-haiku-4-5',
      // Kept for existing frozen projects; new defaults use an active model.
      'claude-sonnet-4-5',
      'claude-sonnet-4-20250514',
      'claude-opus-4-20250514',
      'claude-haiku-4-20250514',
      'claude-3-5-sonnet-20241022',
      'claude-3-5-haiku-20241022',
    ],
    defaultModel: 'claude-sonnet-4-6',
    supportsTemperature: true,
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    endpointProfile: 'deepseek-official',
    verificationUrl: 'https://api.deepseek.com/models',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    defaultModel: 'deepseek-flash',
    supportsTemperature: false,
  },
  'dashscope-cn': {
    id: 'dashscope-cn',
    label: '阿里云百炼 Qwen（中国大陆）',
    endpointProfile: 'dashscope-cn-official',
    verificationUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
    models: ['qwen-plus'],
    defaultModel: 'qwen-plus',
    supportsTemperature: true,
  },
  'dashscope-intl': {
    id: 'dashscope-intl',
    label: '阿里云百炼 Qwen（国际）',
    endpointProfile: 'dashscope-intl-official',
    verificationUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models',
    models: ['qwen-plus'],
    defaultModel: 'qwen-plus',
    supportsTemperature: true,
  },
};

export function providerLabel(provider: CredentialProvider): string {
  return SERVICECHECK_PROVIDER_CONFIGS[provider].label;
}

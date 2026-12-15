export const SUPPORTED_CREDENTIAL_PROVIDERS = [
  'openai',
  'anthropic',
  'deepseek',
  'dashscope-cn',
  'dashscope-intl',
] as const;
export type CredentialProvider = (typeof SUPPORTED_CREDENTIAL_PROVIDERS)[number];

export interface CredentialStatus {
  provider: CredentialProvider;
  configured: boolean;
  last4?: string;
  expiresInSeconds?: number;
}

/** Safe payload for future Bull jobs. It deliberately cannot contain an API key. */
export interface CredentialReference {
  workspaceId: string;
  provider: CredentialProvider;
}

export function isCredentialProvider(value: string): value is CredentialProvider {
  return (SUPPORTED_CREDENTIAL_PROVIDERS as readonly string[]).includes(value);
}


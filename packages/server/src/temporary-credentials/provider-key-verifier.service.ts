import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { CredentialProvider } from './credential.types';
import { SERVICECHECK_PROVIDER_CONFIGS } from './provider-registry';

@Injectable()
export class ProviderKeyVerifierService {
  async verify(provider: CredentialProvider, apiKey: string): Promise<void> {
    const request = this.requestFor(provider, apiKey);
    let response: Response;
    try {
      response = await fetch(request.url, {
        method: 'GET',
        headers: request.headers,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error: unknown) {
      if ((error as { name?: string }).name === 'TimeoutError') {
        throw new ServiceUnavailableException('模型供应商连接超时，请稍后重试');
      }
      throw new ServiceUnavailableException('模型供应商连接测试暂时不可用');
    }

    if (response.status === 401 || response.status === 403) {
      throw new BadRequestException('API Key 验证失败');
    }
    if (response.status === 429) {
      throw new ServiceUnavailableException('模型供应商请求过于频繁，请稍后重试');
    }
    if (response.status >= 500) {
      throw new ServiceUnavailableException('模型供应商服务暂时不可用，请稍后重试');
    }
    if (!response.ok) {
      // Do not forward a provider response body: it may contain request details or credentials.
      throw new ServiceUnavailableException('模型供应商连接测试未成功');
    }
  }

  private requestFor(
    provider: CredentialProvider,
    apiKey: string,
  ): { url: string; headers: Record<string, string> } {
    const config = SERVICECHECK_PROVIDER_CONFIGS[provider];
    return {
      url: config.verificationUrl,
      headers: provider === 'anthropic' ? {
        Authorization: `Bearer ${apiKey}`,
        'anthropic-version': '2026-10-21',
      } : { Authorization: `Bearer ${apiKey}` },
    };
  }
}


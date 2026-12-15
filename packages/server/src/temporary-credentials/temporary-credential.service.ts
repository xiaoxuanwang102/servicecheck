import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CredentialCipherService, EncryptedCredentialEnvelope } from './credential-cipher.service';
import { CredentialStore } from './credential.store';
import { ProviderKeyVerifierService } from './provider-key-verifier.service';
import {
  CredentialProvider,
  CredentialStatus,
  isCredentialProvider,
  SUPPORTED_CREDENTIAL_PROVIDERS,
} from './credential.types';

export const DEFAULT_CREDENTIAL_TTL_SECONDS = 2 * 60 * 60;

@Injectable()
export class TemporaryCredentialService {
  constructor(
    private readonly store: CredentialStore,
    private readonly cipher: CredentialCipherService,
    private readonly verifier: ProviderKeyVerifierService,
    private readonly config: ConfigService,
  ) {}

  async testAndStore(
    workspaceId: string,
    providerValue: string,
    apiKey: string,
  ): Promise<CredentialStatus> {
    const provider = this.provider(providerValue);
    const normalizedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!normalizedKey || normalizedKey.length > 4096) {
      throw new BadRequestException('请输入有效的 API Key');
    }

    await this.verifier.verify(provider, normalizedKey);
    const envelope = this.cipher.encrypt(workspaceId, provider, normalizedKey);
    await this.store.set(
      this.redisKey(workspaceId, provider),
      JSON.stringify(envelope),
      this.ttlSeconds(),
    );
    return {
      provider,
      configured: true,
      last4: envelope.last4,
      expiresInSeconds: this.ttlSeconds(),
    };
  }

  async status(workspaceId: string, providerValue: string): Promise<CredentialStatus> {
    const provider = this.provider(providerValue);
    const key = this.redisKey(workspaceId, provider);
    const [stored, ttl] = await Promise.all([this.store.get(key), this.store.ttl(key)]);
    if (!stored || ttl <= 0) return { provider, configured: false };
    const envelope = this.parseEnvelope(stored);
    return {
      provider,
      configured: true,
      last4: envelope.last4,
      expiresInSeconds: ttl,
    };
  }

  async statuses(workspaceId: string): Promise<CredentialStatus[]> {
    return Promise.all(
      SUPPORTED_CREDENTIAL_PROVIDERS.map((provider) =>
        this.status(workspaceId, provider),
      ),
    );
  }

  async clear(workspaceId: string, providerValue: string): Promise<void> {
    const provider = this.provider(providerValue);
    await this.store.delete(this.redisKey(workspaceId, provider));
  }

  /** Worker-only resolution. Never expose this value through a controller, job, log, or trace. */
  async resolveForWorker(
    workspaceId: string,
    providerValue: string,
  ): Promise<string> {
    const provider = this.provider(providerValue);
    const stored = await this.store.get(this.redisKey(workspaceId, provider));
    if (!stored) throw new NotFoundException('临时 API Key 未配置或已过期');
    return this.cipher.decrypt(workspaceId, provider, this.parseEnvelope(stored));
  }

  private provider(value: string): CredentialProvider {
    if (!isCredentialProvider(value)) {
      throw new BadRequestException('不支持的模型供应商');
    }
    return value;
  }

  private ttlSeconds(): number {
    const configured = Number(
      this.config.get<string>('SERVICECHECK_CREDENTIAL_TTL_SECONDS') ||
        DEFAULT_CREDENTIAL_TTL_SECONDS,
    );
    return Number.isInteger(configured) && configured > 0
      ? configured
      : DEFAULT_CREDENTIAL_TTL_SECONDS;
  }

  private redisKey(workspaceId: string, provider: CredentialProvider): string {
    return `servicecheck:credential:${workspaceId}:${provider}`;
  }

  private parseEnvelope(value: string): EncryptedCredentialEnvelope {
    const parsed = JSON.parse(value) as EncryptedCredentialEnvelope;
    if (
      parsed.version !== 1 ||
      parsed.algorithm !== 'A256GCM' ||
      typeof parsed.ciphertext !== 'string' ||
      typeof parsed.authTag !== 'string' ||
      typeof parsed.iv !== 'string' ||
      typeof parsed.last4 !== 'string'
    ) {
      throw new Error('Invalid credential envelope in Redis');
    }
    return parsed;
  }
}


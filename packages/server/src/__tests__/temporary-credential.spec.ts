import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CredentialCipherService } from '../temporary-credentials/credential-cipher.service';
import { CredentialStore } from '../temporary-credentials/credential.store';
import { ProviderKeyVerifierService } from '../temporary-credentials/provider-key-verifier.service';
import {
  DEFAULT_CREDENTIAL_TTL_SECONDS,
  TemporaryCredentialService,
} from '../temporary-credentials/temporary-credential.service';

class MemoryCredentialStore extends CredentialStore {
  values = new Map<string, string>();
  ttls = new Map<string, number>();

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.values.set(key, value);
    this.ttls.set(key, ttlSeconds);
  }

  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async ttl(key: string): Promise<number> {
    return this.ttls.get(key) ?? -2;
  }

  async delete(key: string): Promise<void> {
    this.values.delete(key);
    this.ttls.delete(key);
  }
}

describe('TemporaryCredentialService', () => {
  const encryptionKey = Buffer.alloc(32, 7).toString('base64');
  const apiKey = 'sk-test-secret-1234567890';
  let store: MemoryCredentialStore;
  let cipher: CredentialCipherService;
  let verifier: { verify: jest.Mock };
  let service: TemporaryCredentialService;

  beforeEach(() => {
    store = new MemoryCredentialStore();
    const config = {
      get: jest.fn((name: string) =>
        name === 'SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY'
          ? encryptionKey
          : undefined,
      ),
    } as unknown as ConfigService;
    cipher = new CredentialCipherService(config);
    verifier = { verify: jest.fn().mockResolvedValue(undefined) };
    service = new TemporaryCredentialService(
      store,
      cipher,
      verifier as unknown as ProviderKeyVerifierService,
      config,
    );
  });

  it('verifies then stores only an encrypted two-hour lease', async () => {
    const status = await service.testAndStore('workspace-a', 'openai', apiKey);
    const stored = [...store.values.values()][0];

    expect(verifier.verify).toHaveBeenCalledWith('openai', apiKey);
    expect(stored).not.toContain(apiKey);
    expect(JSON.parse(stored)).toMatchObject({
      version: 1,
      algorithm: 'A256GCM',
      last4: '7890',
    });
    expect(status).toEqual({
      provider: 'openai',
      configured: true,
      last4: '7890',
      expiresInSeconds: DEFAULT_CREDENTIAL_TTL_SECONDS,
    });
  });

  it('returns only status metadata and resolves plaintext only through the worker method', async () => {
    await service.testAndStore('workspace-a', 'anthropic', apiKey);

    const status = await service.status('workspace-a', 'anthropic');
    expect(JSON.stringify(status)).not.toContain(apiKey);
    expect(status).toMatchObject({ configured: true, last4: '7890' });
    await expect(service.resolveForWorker('workspace-a', 'anthropic')).resolves.toBe(apiKey);
  });

  it('binds ciphertext to workspace and provider through authenticated data', async () => {
    await service.testAndStore('workspace-a', 'openai', apiKey);
    const stored = [...store.values.values()][0];
    store.values.set('servicecheck:credential:workspace-b:openai', stored);
    store.ttls.set('servicecheck:credential:workspace-b:openai', 60);

    await expect(service.resolveForWorker('workspace-b', 'openai')).rejects.toThrow();
  });

  it('does not expose another workspace credential', async () => {
    await service.testAndStore('workspace-a', 'openai', apiKey);
    expect(await service.status('workspace-b', 'openai')).toEqual({
      provider: 'openai',
      configured: false,
    });
    await expect(service.resolveForWorker('workspace-b', 'openai')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('keeps named-provider credentials in independent encrypted slots', async () => {
    await service.testAndStore('workspace-a', 'deepseek', 'deepseek-secret-1234');
    await service.testAndStore('workspace-a', 'dashscope-cn', 'dashscope-cn-secret-5678');
    await expect(service.resolveForWorker('workspace-a', 'deepseek'))
      .resolves.toBe('deepseek-secret-1234');
    await expect(service.resolveForWorker('workspace-a', 'dashscope-cn'))
      .resolves.toBe('dashscope-cn-secret-5678');
    await expect(service.resolveForWorker('workspace-a', 'dashscope-intl'))
      .rejects.toThrow(NotFoundException);
  });

  it('rejects unsupported providers before making a network request', async () => {
    await expect(
      service.testAndStore('workspace-a', 'custom-http', apiKey),
    ).rejects.toThrow(BadRequestException);
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('clears a lease immediately', async () => {
    await service.testAndStore('workspace-a', 'openai', apiKey);
    await service.clear('workspace-a', 'openai');
    expect(await service.status('workspace-a', 'openai')).toEqual({
      provider: 'openai',
      configured: false,
    });
  });

  it('uses fresh nonces for the same key', () => {
    const first = cipher.encrypt('workspace-a', 'openai', apiKey);
    const second = cipher.encrypt('workspace-a', 'openai', apiKey);
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });
});

describe('ProviderKeyVerifierService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('tests OpenAI only against the fixed official endpoint', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: true, status: 200 } as Response);
    await new ProviderKeyVerifierService().verify('openai', 'secret');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.openai.com/v1/models',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer secret' },
        redirect: 'error',
      }),
    );
  });

  it('does not echo provider response content for an invalid key', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'provider accidentally echoed secret',
    } as unknown as Response);
    await expect(
      new ProviderKeyVerifierService().verify('anthropic', 'secret'),
    ).rejects.toMatchObject({ message: 'API Key 验证失败' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/models?limit=1',
      expect.objectContaining({
        headers: {
          Authorization: 'Bearer secret',
          'anthropic-version': '2026-10-21',
        },
      }),
    );
  });

  it.each([
    ['deepseek', 'https://api.deepseek.com/models'],
    ['dashscope-cn', 'https://dashscope.aliyuncs.com/compatible-mode/v1/models'],
    ['dashscope-intl', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models'],
  ] as const)('tests %s only against its fixed official endpoint', async (provider, endpoint) => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200 } as Response);
    await new ProviderKeyVerifierService().verify(provider, 'region-secret');
    expect(fetchMock).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      method: 'GET',
      headers: { Authorization: 'Bearer region-secret' },
      redirect: 'error',
    }));
  });

  it.each([
    [429, '模型供应商请求过于频繁，请稍后重试'],
    [503, '模型供应商服务暂时不可用，请稍后重试'],
  ])('turns provider status %i into a safe Chinese error', async (status, message) => {
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status } as Response);
    await expect(new ProviderKeyVerifierService().verify('deepseek', 'secret'))
      .rejects.toMatchObject({ message });
  });

  it('turns a verification timeout into a safe Chinese error', async () => {
    const timeout = new Error('provider details must not be forwarded');
    timeout.name = 'TimeoutError';
    jest.spyOn(global, 'fetch').mockRejectedValue(timeout);
    await expect(new ProviderKeyVerifierService().verify('dashscope-cn', 'secret'))
      .rejects.toMatchObject({ message: '模型供应商连接超时，请稍后重试' });
  });
});


import type { AxiosInstance } from 'axios';
import { unwrapResponse } from '../client';
import type { ServiceCheckProvider, TemporaryCredentialStatus } from '../types';

export class TemporaryCredentialsModule {
  constructor(private readonly http: AxiosInstance) {}

  async list(): Promise<TemporaryCredentialStatus[]> {
    const response = await this.http.get('/servicecheck/credentials');
    return unwrapResponse<{ credentials: TemporaryCredentialStatus[] }>(response).credentials;
  }

  async testAndStore(
    provider: ServiceCheckProvider,
    apiKey: string,
  ): Promise<TemporaryCredentialStatus> {
    const response = await this.http.put(`/servicecheck/credentials/${provider}`, { apiKey });
    return unwrapResponse<{ credential: TemporaryCredentialStatus }>(response).credential;
  }

  async clear(provider: ServiceCheckProvider): Promise<void> {
    await this.http.delete(`/servicecheck/credentials/${provider}`);
  }
}


import type { AxiosInstance } from 'axios';
import { unwrapResponse } from '../client';
import type { UserTestSession } from '../types';

export class ServiceCheckUserTestsModule {
  constructor(private readonly http: AxiosInstance) {}
  async list(): Promise<UserTestSession[]> { return unwrapResponse<UserTestSession[]>(await this.http.get('/servicecheck/user-tests')); }
  async start(participantCode: string, projectId: string): Promise<UserTestSession> { return unwrapResponse<UserTestSession>(await this.http.post('/servicecheck/user-tests', { participantCode, projectId })); }
  async addAction(id: string, code: string): Promise<UserTestSession> { return unwrapResponse<UserTestSession>(await this.http.post(`/servicecheck/user-tests/${id}/actions`, { code })); }
  async finish(id: string, input: { finalDecision: 'accepted' | 'rejected' | 'undecided'; feedback: string; taskSucceeded: boolean; hardestStep: string; usabilityScore: number; observerNotes: string }): Promise<UserTestSession> { return unwrapResponse<UserTestSession>(await this.http.post(`/servicecheck/user-tests/${id}/finish`, input)); }
  async export(format: 'json' | 'csv'): Promise<{ body: string; filename: string }> {
    const response = await this.http.get('/servicecheck/user-tests/export/download', { params: { format }, responseType: 'text' });
    return { body: String(response.data), filename: `servicecheck-user-tests.${format}` };
  }
}

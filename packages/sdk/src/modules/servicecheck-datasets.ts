import type { AxiosInstance } from 'axios';
import { unwrapResponse } from '../client';
import type { DatasetCandidate, DatasetSource, DatasetUploadPreview } from '../types';

export class ServiceCheckDatasetsModule {
  constructor(private readonly http: AxiosInstance) {}

  async sources(): Promise<DatasetSource[]> {
    const response = await this.http.get('/servicecheck/dataset-sources');
    return unwrapResponse<{ sources: DatasetSource[] }>(response).sources;
  }

  async candidates(filters: { sourceId?: string; language?: string; intent?: string; limit?: number } = {}) {
    const response = await this.http.get('/servicecheck/dataset-sources/candidates', { params: filters });
    return unwrapResponse<{ candidates: DatasetCandidate[]; total: number; policyNotice: string }>(response);
  }

  async previewUpload(file: File): Promise<DatasetUploadPreview> {
    const form = new FormData();
    form.append('file', file);
    const response = await this.http.post('/servicecheck/dataset-sources/preview-upload', form);
    return unwrapResponse<DatasetUploadPreview>(response);
  }
}

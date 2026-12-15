import type { AxiosInstance } from 'axios';
import { unwrapResponse } from '../client';
import type {
  BaselineEvaluation,
  BaselineEvaluationDetail,
  CreateServiceCheckProject,
  KnowledgeBaseVersion,
  OptimizationTask,
  ParsedKnowledgeFile,
  PromptVersion,
  ServiceCheckProject,
  ServiceCheckProjectDetail,
} from '../types';

export class ServiceCheckProjectsModule {
  constructor(private readonly http: AxiosInstance) {}

  async list(): Promise<ServiceCheckProject[]> {
    const response = await this.http.get('/servicecheck/projects');
    return unwrapResponse<{ projects: ServiceCheckProject[] }>(response).projects;
  }

  async create(input: CreateServiceCheckProject): Promise<ServiceCheckProjectDetail> {
    const response = await this.http.post('/servicecheck/projects', input);
    return unwrapResponse<ServiceCheckProjectDetail>(response);
  }

  async parseKnowledgeFile(file: File): Promise<ParsedKnowledgeFile> {
    const form = new FormData();
    form.append('file', file);
    const response = await this.http.post('/servicecheck/knowledge-files/parse', form);
    return unwrapResponse<ParsedKnowledgeFile>(response);
  }

  async get(projectId: string): Promise<ServiceCheckProjectDetail> {
    const response = await this.http.get(`/servicecheck/projects/${projectId}`);
    return unwrapResponse<ServiceCheckProjectDetail>(response);
  }

  async promptVersions(projectId: string): Promise<PromptVersion[]> {
    const response = await this.http.get(`/servicecheck/projects/${projectId}/prompt-versions`);
    return unwrapResponse<{ promptVersions: PromptVersion[] }>(response).promptVersions;
  }

  async createPromptVersion(
    projectId: string,
    input: { content: string; parentVersionId?: string; changeSummary?: string },
  ): Promise<PromptVersion> {
    const response = await this.http.post(
      `/servicecheck/projects/${projectId}/prompt-versions`,
      input,
    );
    return unwrapResponse<{ promptVersion: PromptVersion }>(response).promptVersion;
  }

  async knowledgeBaseVersions(projectId: string): Promise<KnowledgeBaseVersion[]> {
    const response = await this.http.get(
      `/servicecheck/projects/${projectId}/knowledge-base-versions`,
    );
    return unwrapResponse<{ knowledgeBaseVersions: KnowledgeBaseVersion[] }>(response)
      .knowledgeBaseVersions;
  }

  async startBaselineEvaluation(projectId: string): Promise<BaselineEvaluation> {
    const response = await this.http.post(
      `/servicecheck/projects/${projectId}/baseline-evaluations`,
    );
    return unwrapResponse<BaselineEvaluation>(response);
  }

  async baselineEvaluations(projectId: string): Promise<BaselineEvaluation[]> {
    const response = await this.http.get(
      `/servicecheck/projects/${projectId}/baseline-evaluations`,
    );
    return unwrapResponse<BaselineEvaluation[]>(response);
  }

  async baselineEvaluation(
    projectId: string,
    evaluationId: string,
  ): Promise<BaselineEvaluationDetail> {
    const response = await this.http.get(
      `/servicecheck/projects/${projectId}/baseline-evaluations/${evaluationId}`,
    );
    return unwrapResponse<BaselineEvaluationDetail>(response);
  }

  async startOptimization(
    projectId: string,
    input: { baselineEvaluationId: string; selectedCaseIds?: string[] },
  ): Promise<OptimizationTask> {
    const response = await this.http.post(
      `/servicecheck/projects/${projectId}/optimization-tasks`,
      input,
    );
    return unwrapResponse<OptimizationTask>(response);
  }

  async optimizationTasks(projectId: string): Promise<OptimizationTask[]> {
    const response = await this.http.get(
      `/servicecheck/projects/${projectId}/optimization-tasks`,
    );
    return unwrapResponse<OptimizationTask[]>(response);
  }

  async optimizationTask(projectId: string, taskId: string): Promise<OptimizationTask> {
    const response = await this.http.get(
      `/servicecheck/projects/${projectId}/optimization-tasks/${taskId}`,
    );
    return unwrapResponse<OptimizationTask>(response);
  }

  async exportOptimizationTrace(
    projectId: string,
    taskId: string,
    format: 'json' | 'jsonl',
  ): Promise<string> {
    const response = await this.http.get(
      `/servicecheck/projects/${projectId}/optimization-tasks/${taskId}/export`,
      { params: { format }, responseType: 'text' },
    );
    return typeof response.data === 'string' ? response.data : JSON.stringify(response.data, null, 2);
  }

  async decideOptimization(
    projectId: string,
    taskId: string,
    input: { decision: 'accepted' | 'rejected'; note?: string },
  ): Promise<OptimizationTask> {
    const response = await this.http.post(
      `/servicecheck/projects/${projectId}/optimization-tasks/${taskId}/decision`,
      input,
    );
    return unwrapResponse<OptimizationTask>(response);
  }

  async reviewOptimizationAndRun(
    projectId: string,
    taskId: string,
    input: { action: 'confirm' | 'edit_and_run'; editedPrompt?: string; note?: string },
  ): Promise<OptimizationTask> {
    const response = await this.http.post(
      `/servicecheck/projects/${projectId}/optimization-tasks/${taskId}/regression`,
      input,
    );
    return unwrapResponse<OptimizationTask>(response);
  }
}


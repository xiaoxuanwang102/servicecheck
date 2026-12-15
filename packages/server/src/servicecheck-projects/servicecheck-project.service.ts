import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { inWorkspace, workspaceObjectId } from '../workspace/workspace-isolation';
import { EXAMPLE_PROJECT, EXAMPLE_PROJECT_TEMPLATE_KEY } from './example-project';
import {
  KnowledgeBaseVersion,
  KnowledgeBaseVersionDocument,
} from './knowledge-base-version.schema';
import { PromptVersion, PromptVersionDocument } from './prompt-version.schema';
import {
  ServiceCheckProject,
  ServiceCheckProjectDocument,
} from './project.schema';
import {
  CredentialProvider,
  isCredentialProvider,
} from '../temporary-credentials/credential.types';
import { SERVICECHECK_PROVIDER_CONFIGS } from '../temporary-credentials/provider-registry';

const MAX_PROMPT_CHARS = 30_000;
const MAX_KNOWLEDGE_CHARS = 50_000;
export const MAX_REAL_PROJECTS_PER_WORKSPACE = 5;
export const MAX_PROMPT_VERSIONS_PER_PROJECT = 20;
export const KNOWLEDGE_INJECTION_LIMIT_CHARS = 20_000;

export interface CreateProjectInput {
  name: string;
  description?: string;
  prompt: string;
  knowledgeContent: string;
  knowledgeSourceName?: string;
  knowledgeMimeType?: 'text/plain' | 'text/markdown' | 'application/pdf';
  knowledgeOriginalCharCount?: number;
  provider?: CredentialProvider;
  model?: string;
  baseUrl?: never;
  endpoint?: never;
  host?: never;
}

@Injectable()
export class ServiceCheckProjectService {
  constructor(
    @InjectModel(ServiceCheckProject.name)
    private readonly projectModel: Model<ServiceCheckProjectDocument>,
    @InjectModel(PromptVersion.name)
    private readonly promptVersionModel: Model<PromptVersionDocument>,
    @InjectModel(KnowledgeBaseVersion.name)
    private readonly knowledgeVersionModel: Model<KnowledgeBaseVersionDocument>,
  ) {}

  async ensureExampleProject(workspaceId: string): Promise<void> {
    const existing = await this.projectModel.findOne(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, {
        templateKey: EXAMPLE_PROJECT_TEMPLATE_KEY,
      }),
    );
    if (existing) {
      if (!existing.isDemo) {
        await this.projectModel.updateOne(
          inWorkspace<ServiceCheckProjectDocument>(workspaceId, { _id: existing._id }),
          { $set: { isDemo: true } },
        );
      }
      return;
    }
    try {
      await this.create(workspaceId, {
        name: EXAMPLE_PROJECT.name,
        description: EXAMPLE_PROJECT.description,
        prompt: EXAMPLE_PROJECT.prompt,
        knowledgeContent: EXAMPLE_PROJECT.knowledge,
        knowledgeSourceName: '星河商城售后政策.md',
        provider: 'openai',
        model: 'gpt-4o-mini',
      }, EXAMPLE_PROJECT_TEMPLATE_KEY);
    } catch (error: any) {
      // Concurrent first requests can race; the compound unique index chooses the winner.
      if (error?.code !== 11000 && !(error instanceof ConflictException)) throw error;
    }
  }

  async create(
    workspaceId: string,
    input: CreateProjectInput,
    templateKey?: string,
  ) {
    const normalized = this.validate(input);
    if (!templateKey) {
      const projectCount = await this.projectModel.countDocuments(
        inWorkspace<ServiceCheckProjectDocument>(workspaceId, { isDemo: { $ne: true } }),
      );
      if (projectCount >= MAX_REAL_PROJECTS_PER_WORKSPACE) {
        throw new ConflictException(`每个匿名工作区最多创建 ${MAX_REAL_PROJECTS_PER_WORKSPACE} 个项目`);
      }
    }
    const workspaceObject = workspaceObjectId(workspaceId);
    let project: ServiceCheckProjectDocument;
    try {
      project = await this.projectModel.create({
        workspaceId: workspaceObject,
        name: normalized.name,
        description: normalized.description,
        templateKey,
        isDemo: Boolean(templateKey),
        modelConfig: {
          provider: normalized.provider,
          endpointProfile: normalized.endpointProfile,
          model: normalized.model,
          temperature: 0.2,
          maxTokens: 800,
        },
        evaluationConfig: {
          judgeProvider: normalized.provider,
          judgeEndpointProfile: normalized.endpointProfile,
          judgeModel: normalized.model,
          rubricVersion: 'cn-ecommerce-rubric-v1',
          hardRuleVersion: 'cn-ecommerce-hard-rules-v1',
        },
      });
    } catch (error: any) {
      if (error?.code === 11000) throw new ConflictException('当前工作区已存在同名项目');
      throw error;
    }
    const projectId = project._id as Types.ObjectId;

    const knowledge = await this.createKnowledgeVersionInternal(
      workspaceId,
      project,
      normalized.knowledgeContent,
      normalized.knowledgeSourceName,
      normalized.knowledgeMimeType,
      normalized.knowledgeOriginalCharCount,
      '初始知识库',
    );
    const prompt = await this.createPromptVersionInternal(
      workspaceId,
      project,
      normalized.prompt,
      knowledge._id,
      undefined,
      'user',
      '初始 Prompt',
      'draft',
    );
    await this.projectModel.findOneAndUpdate(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, { _id: projectId }),
      {
        $set: {
          currentPromptVersionId: prompt._id,
          currentKnowledgeBaseVersionId: knowledge._id,
        },
      },
    );
    return this.getById(workspaceId, projectId.toString());
  }

  async list(workspaceId: string) {
    await this.ensureExampleProject(workspaceId);
    return this.projectModel
      .find(inWorkspace<ServiceCheckProjectDocument>(workspaceId))
      .sort({ createdAt: -1 });
  }

  async getById(workspaceId: string, projectId: string) {
    const project = await this.findProject(workspaceId, projectId);
    const [promptVersion, knowledgeBaseVersion] = await Promise.all([
      project.currentPromptVersionId
        ? this.promptVersionModel.findOne(
            inWorkspace<PromptVersionDocument>(workspaceId, {
              _id: project.currentPromptVersionId,
              projectId: project._id,
            }),
          )
        : null,
      project.currentKnowledgeBaseVersionId
        ? this.knowledgeVersionModel.findOne(
            inWorkspace<KnowledgeBaseVersionDocument>(workspaceId, {
              _id: project.currentKnowledgeBaseVersionId,
              projectId: project._id,
            }),
          )
        : null,
    ]);
    return { project, promptVersion, knowledgeBaseVersion };
  }

  async listPromptVersions(workspaceId: string, projectId: string) {
    const project = await this.findProject(workspaceId, projectId);
    return this.promptVersionModel
      .find(
        inWorkspace<PromptVersionDocument>(workspaceId, { projectId: project._id }),
      )
      .sort({ version: -1 });
  }

  async createPromptVersion(
    workspaceId: string,
    projectId: string,
    input: { content: string; parentVersionId?: string; changeSummary?: string },
  ) {
    return this.createUserEditedPromptVersion(workspaceId, projectId, input);
  }

  async createHumanEditedCandidate(
    workspaceId: string,
    projectId: string,
    input: { content: string; parentVersionId: string; changeSummary?: string; sourceOptimizationTaskId: string },
  ) {
    if (!Types.ObjectId.isValid(input.sourceOptimizationTaskId)) {
      throw new NotFoundException('来源优化任务不存在');
    }
    return this.createUserEditedPromptVersion(
      workspaceId,
      projectId,
      input,
      new Types.ObjectId(input.sourceOptimizationTaskId),
    );
  }

  private async createUserEditedPromptVersion(
    workspaceId: string,
    projectId: string,
    input: { content: string; parentVersionId?: string; changeSummary?: string },
    sourceOptimizationTaskId?: Types.ObjectId,
  ) {
    const project = await this.findProject(workspaceId, projectId);
    const versionCount = await this.promptVersionModel.countDocuments(
      inWorkspace<PromptVersionDocument>(workspaceId, { projectId: project._id }),
    );
    if (versionCount >= MAX_PROMPT_VERSIONS_PER_PROJECT) {
      throw new ConflictException(`每个项目最多保留 ${MAX_PROMPT_VERSIONS_PER_PROJECT} 个 Prompt 版本`);
    }
    const content = this.requiredText(input.content, 'Prompt', MAX_PROMPT_CHARS);
    if (input.parentVersionId && !Types.ObjectId.isValid(input.parentVersionId)) {
      throw new NotFoundException('父 Prompt 版本不存在');
    }
    const parentId = input.parentVersionId
      ? new Types.ObjectId(input.parentVersionId)
      : project.currentPromptVersionId;
    if (!parentId) throw new BadRequestException('缺少父 Prompt 版本');
    const parent = await this.promptVersionModel.findOne(
      inWorkspace<PromptVersionDocument>(workspaceId, {
        _id: parentId,
        projectId: project._id,
      }),
    );
    if (!parent) throw new NotFoundException('父 Prompt 版本不存在');

    const version = await this.createPromptVersionInternal(
      workspaceId,
      project,
      content,
      parent.knowledgeBaseVersionId,
      parent._id,
      'user_edit',
      (input.changeSummary || '用户编辑').slice(0, 500),
      'candidate',
      sourceOptimizationTaskId,
    );
    await this.projectModel.findOneAndUpdate(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, { _id: project._id }),
      { $set: { currentPromptVersionId: version._id } },
    );
    return version;
  }

  async createOptimizerPromptVersion(
    workspaceId: string,
    projectId: string,
    input: { content: string; parentVersionId: string; changeSummary: string; sourceOptimizationTaskId: string },
  ) {
    const project = await this.findProject(workspaceId, projectId);
    if (!Types.ObjectId.isValid(input.sourceOptimizationTaskId)) {
      throw new NotFoundException('来源优化任务不存在');
    }
    const content = this.requiredText(input.content, 'Prompt', MAX_PROMPT_CHARS);
    if (!Types.ObjectId.isValid(input.parentVersionId)) {
      throw new NotFoundException('基线 Prompt 版本不存在');
    }
    const parent = await this.promptVersionModel.findOne(
      inWorkspace<PromptVersionDocument>(workspaceId, {
        _id: new Types.ObjectId(input.parentVersionId),
        projectId: project._id,
      }),
    );
    if (!parent || parent.status !== 'baseline') {
      throw new NotFoundException('基线 Prompt 版本不存在');
    }
    const version = await this.createPromptVersionInternal(
      workspaceId,
      project,
      content,
      parent.knowledgeBaseVersionId,
      parent._id,
      'optimizer',
      input.changeSummary.slice(0, 500),
      'candidate',
      new Types.ObjectId(input.sourceOptimizationTaskId),
    );
    await this.projectModel.findOneAndUpdate(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, { _id: project._id }),
      { $set: { currentPromptVersionId: version._id } },
    );
    return version;
  }

  async decideCandidate(
    workspaceId: string,
    projectId: string,
    candidateVersionId: string,
    baselineVersionId: string,
    decision: 'accepted' | 'rejected',
  ) {
    const project = await this.findProject(workspaceId, projectId);
    if (!Types.ObjectId.isValid(candidateVersionId) || !Types.ObjectId.isValid(baselineVersionId)) {
      throw new NotFoundException('候选 Prompt 版本不存在');
    }
    const [candidate, baseline] = await Promise.all([
      this.promptVersionModel.findOne(inWorkspace<PromptVersionDocument>(workspaceId, {
        _id: new Types.ObjectId(candidateVersionId), projectId: project._id, status: 'candidate',
      })),
      this.promptVersionModel.findOne(inWorkspace<PromptVersionDocument>(workspaceId, {
        _id: new Types.ObjectId(baselineVersionId), projectId: project._id, status: 'baseline',
      })),
    ]);
    if (!candidate || !baseline) throw new NotFoundException('候选或基线 Prompt 版本不存在');
    await this.promptVersionModel.updateOne(
      inWorkspace<PromptVersionDocument>(workspaceId, { _id: candidate._id }),
      { $set: { status: decision } },
    );
    await this.projectModel.findOneAndUpdate(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, { _id: project._id }),
      { $set: { currentPromptVersionId: decision === 'accepted' ? candidate._id : baseline._id } },
    );
  }

  async listKnowledgeVersions(workspaceId: string, projectId: string) {
    const project = await this.findProject(workspaceId, projectId);
    return this.knowledgeVersionModel
      .find(
        inWorkspace<KnowledgeBaseVersionDocument>(workspaceId, {
          projectId: project._id,
        }),
      )
      .sort({ version: -1 });
  }

  private async createPromptVersionInternal(
    workspaceId: string,
    project: ServiceCheckProjectDocument,
    content: string,
    knowledgeBaseVersionId: Types.ObjectId,
    parentVersionId: Types.ObjectId | undefined,
    source: 'user' | 'optimizer' | 'user_edit',
    changeSummary: string,
    status: 'draft' | 'candidate',
    sourceOptimizationTaskId?: Types.ObjectId,
  ) {
    const numbered = await this.projectModel.findOneAndUpdate(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, { _id: project._id }),
      { $inc: { promptVersionCounter: 1 } },
      { new: true },
    );
    if (!numbered) throw new NotFoundException('项目不存在');
    return this.promptVersionModel.create({
      workspaceId: workspaceObjectId(workspaceId),
      projectId: project._id,
      parentVersionId,
      sourceOptimizationTaskId,
      version: numbered.promptVersionCounter,
      content,
      contentHash: this.hash(content),
      source,
      changeSummary,
      status,
      knowledgeBaseVersionId,
      modelConfigSnapshot: { ...project.modelConfig },
      evaluationConfigSnapshot: { ...project.evaluationConfig },
    });
  }

  private async createKnowledgeVersionInternal(
    workspaceId: string,
    project: ServiceCheckProjectDocument,
    content: string,
    sourceName: string,
    mimeType: 'text/plain' | 'text/markdown' | 'application/pdf',
    originalCharCount: number,
    changeSummary: string,
  ) {
    const numbered = await this.projectModel.findOneAndUpdate(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, { _id: project._id }),
      { $inc: { knowledgeBaseVersionCounter: 1 } },
      { new: true },
    );
    if (!numbered) throw new NotFoundException('项目不存在');
    return this.knowledgeVersionModel.create({
      workspaceId: workspaceObjectId(workspaceId),
      projectId: project._id,
      version: numbered.knowledgeBaseVersionCounter,
      sourceName,
      mimeType,
      content,
      injectionContent: content.slice(0, KNOWLEDGE_INJECTION_LIMIT_CHARS),
      originalCharCount,
      storedCharCount: content.length,
      storageTruncated: originalCharCount > content.length,
      storageNotice: originalCharCount > content.length
        ? `原文共 ${originalCharCount} 字符，本版本只保存前 ${content.length} 字符。`
        : `原文共 ${originalCharCount} 字符，已全部保存。`,
      injectedCharCount: Math.min(content.length, KNOWLEDGE_INJECTION_LIMIT_CHARS),
      truncated: content.length > KNOWLEDGE_INJECTION_LIMIT_CHARS,
      injectionNotice:
        content.length > KNOWLEDGE_INJECTION_LIMIT_CHARS
          ? `知识库共 ${content.length} 字符，本版本仅向模型注入前 ${KNOWLEDGE_INJECTION_LIMIT_CHARS} 字符。请拆分或精简知识库后重新建立基线。`
          : `知识库共 ${content.length} 字符，已全部注入模型上下文。`,
      contentHash: this.hash(content),
      summary: content.replace(/\s+/g, ' ').slice(0, 200),
      changeSummary,
    });
  }

  private async findProject(workspaceId: string, projectId: string) {
    if (!Types.ObjectId.isValid(projectId)) throw new NotFoundException('项目不存在');
    const project = await this.projectModel.findOne(
      inWorkspace<ServiceCheckProjectDocument>(workspaceId, {
        _id: new Types.ObjectId(projectId),
      }),
    );
    if (!project) throw new NotFoundException('项目不存在');
    return project;
  }

  private validate(input: CreateProjectInput) {
    const unsafe = input as CreateProjectInput & Record<string, unknown>;
    if (unsafe.baseUrl || unsafe.endpoint || unsafe.host) {
      throw new BadRequestException('不支持自定义模型地址，请选择系统提供的官方服务');
    }
    const name = this.requiredText(input.name, '项目名称', 100);
    const prompt = this.requiredText(input.prompt, 'Prompt', MAX_PROMPT_CHARS);
    const knowledgeContent = this.requiredText(
      input.knowledgeContent,
      '知识库内容',
      MAX_KNOWLEDGE_CHARS,
    );
    const requestedProvider = input.provider || 'openai';
    if (!isCredentialProvider(requestedProvider)) {
      throw new BadRequestException('不支持该模型供应商，请选择系统提供的官方服务');
    }
    const provider = requestedProvider;
    const providerConfig = SERVICECHECK_PROVIDER_CONFIGS[provider];
    const model = this.requiredText(
      input.model || providerConfig.defaultModel,
      '模型',
      100,
    );
    if (!providerConfig.models.includes(model)) {
      throw new BadRequestException(`模型 ${model} 不在 ${providerConfig.label} 的可用列表中`);
    }
    const knowledgeMimeType = ['text/plain', 'text/markdown', 'application/pdf'].includes(
      input.knowledgeMimeType || '',
    )
      ? input.knowledgeMimeType as 'text/plain' | 'text/markdown' | 'application/pdf'
      : 'text/markdown';
    const requestedOriginalCount = Number(input.knowledgeOriginalCharCount);
    const knowledgeOriginalCharCount = Number.isSafeInteger(requestedOriginalCount)
      && requestedOriginalCount >= knowledgeContent.length
      && requestedOriginalCount <= 10_000_000
      ? requestedOriginalCount
      : knowledgeContent.length;
    return {
      name,
      description: (input.description || '').trim().slice(0, 500),
      prompt,
      knowledgeContent,
      knowledgeSourceName: (input.knowledgeSourceName || '知识库.md').trim().slice(0, 255),
      knowledgeMimeType,
      knowledgeOriginalCharCount,
      provider,
      endpointProfile: providerConfig.endpointProfile,
      model,
    } as const;
  }

  private requiredText(value: unknown, label: string, max: number): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`${label}不能为空`);
    }
    const normalized = value.trim();
    if (normalized.length > max) {
      throw new BadRequestException(`${label}超过最大长度 ${max}`);
    }
    return normalized;
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}


import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import {
  KnowledgeBaseVersion,
  KnowledgeBaseVersionDocument,
  KnowledgeBaseVersionSchema,
} from '../servicecheck-projects/knowledge-base-version.schema';
import {
  PromptVersion,
  PromptVersionDocument,
  PromptVersionSchema,
} from '../servicecheck-projects/prompt-version.schema';
import {
  ServiceCheckProject,
  ServiceCheckProjectSchema,
} from '../servicecheck-projects/project.schema';
import { ServiceCheckProjectService } from '../servicecheck-projects/servicecheck-project.service';

describe('ServiceCheckProjectService workspace and immutability contract', () => {
  let mongod: MongoMemoryServer;
  let module: TestingModule;
  let service: ServiceCheckProjectService;
  let promptModel: Model<PromptVersionDocument>;
  let knowledgeModel: Model<KnowledgeBaseVersionDocument>;
  let connection: Connection;

  const workspaceA = new Types.ObjectId().toString();
  const workspaceB = new Types.ObjectId().toString();
  const input = {
    name: '测试商城',
    description: '隔离测试',
    prompt: '你是严格遵守政策的中文电商客服。',
    knowledgeContent: '# 退款政策\n退款在 1—3 个工作日发起。',
    knowledgeSourceName: 'policy.md',
    provider: 'openai' as const,
    model: 'gpt-4o-mini',
  };

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    module = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongod.getUri()),
        MongooseModule.forFeature([
          { name: ServiceCheckProject.name, schema: ServiceCheckProjectSchema },
          { name: PromptVersion.name, schema: PromptVersionSchema },
          { name: KnowledgeBaseVersion.name, schema: KnowledgeBaseVersionSchema },
        ]),
      ],
      providers: [ServiceCheckProjectService],
    }).compile();
    await module.init();
    service = module.get(ServiceCheckProjectService);
    promptModel = module.get(getModelToken(PromptVersion.name));
    knowledgeModel = module.get(getModelToken(KnowledgeBaseVersion.name));
    connection = module.get(getConnectionToken());
    await Promise.all([
      connection.model(ServiceCheckProject.name).init(),
      promptModel.init(),
      knowledgeModel.init(),
    ]);
  }, 120_000);

  afterAll(async () => {
    await module?.close();
    await mongod?.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('servicecheck_projects').deleteMany({}),
      connection.collection('servicecheck_prompt_versions').deleteMany({}),
      connection.collection('servicecheck_knowledge_base_versions').deleteMany({}),
    ]);
  });

  it('isolates every read by workspace and permits the same project name across workspaces', async () => {
    const createdA = await service.create(workspaceA, input);
    await service.create(workspaceB, input);

    expect((await service.list(workspaceA)).filter((project) => !project.isDemo)).toHaveLength(1);
    expect((await service.list(workspaceB)).filter((project) => !project.isDemo)).toHaveLength(1);
    await expect(
      service.getById(workspaceB, createdA.project._id.toString()),
    ).rejects.toThrow(NotFoundException);
  });

  it('returns the same user-facing not-found result for malformed and unauthorized project ids', async () => {
    const created = await service.create(workspaceA, input);
    await expect(service.getById(workspaceA, 'not-an-object-id')).rejects.toThrow(
      '项目不存在',
    );
    await expect(
      service.getById(workspaceB, created.project._id.toString()),
    ).rejects.toThrow('项目不存在');
  });

  it('creates append-only child Prompt versions without overwriting the parent', async () => {
    const created = await service.create(workspaceA, input);
    const parent = created.promptVersion!;
    const child = await service.createPromptVersion(workspaceA, created.project._id.toString(), {
      content: `${parent.content}\n新增规则：不得承诺具体到账时间。`,
      parentVersionId: parent._id.toString(),
      changeSummary: '补充退款承诺限制',
    });

    expect(child.version).toBe(2);
    expect(child.parentVersionId?.toString()).toBe(parent._id.toString());
    expect(child.contentHash).not.toBe(parent.contentHash);
    expect((await promptModel.findById(parent._id))?.content).toBe(parent.content);
  });

  it('freezes a named provider, official endpoint profile and allowlisted model', async () => {
    const created = await service.create(workspaceA, {
      ...input,
      name: 'DeepSeek 商城',
      provider: 'deepseek',
      model: 'deepseek-flash',
    });
    expect(created.project.modelConfig).toMatchObject({
      provider: 'deepseek',
      endpointProfile: 'deepseek-official',
      model: 'deepseek-flash',
    });
    expect(created.promptVersion?.modelConfigSnapshot).toMatchObject({
      provider: 'deepseek',
      endpointProfile: 'deepseek-official',
      model: 'deepseek-flash',
    });
  });

  it('rejects non-allowlisted models and custom endpoint fields', async () => {
    await expect(service.create(workspaceA, {
      ...input,
      name: '非法模型',
      provider: 'deepseek',
      model: 'user-controlled-model',
    })).rejects.toThrow(BadRequestException);
    await expect(service.create(workspaceA, {
      ...input,
      name: '非法地址',
      baseUrl: 'https://attacker.invalid',
    } as never)).rejects.toThrow('不支持自定义模型地址');
  });

  it('persists immutable parent and optimization-task lineage for a human-edited candidate', async () => {
    const created = await service.create(workspaceA, input);
    const parent = created.promptVersion!;
    const optimizationTaskId = new Types.ObjectId();
    const child = await service.createHumanEditedCandidate(
      workspaceA,
      created.project._id.toString(),
      {
        content: `${parent.content}\n人工补充：无法核实时必须转人工。`,
        parentVersionId: parent._id.toString(),
        sourceOptimizationTaskId: optimizationTaskId.toString(),
        changeSummary: '人工预审编辑',
      },
    );

    expect(child.parentVersionId?.toString()).toBe(parent._id.toString());
    expect(child.sourceOptimizationTaskId?.toString()).toBe(optimizationTaskId.toString());
    expect(child.source).toBe('user_edit');
    expect((await promptModel.findById(parent._id))?.content).toBe(parent.content);
    await expect(
      promptModel.updateOne(
        { _id: child._id },
        { $set: { sourceOptimizationTaskId: new Types.ObjectId() } },
      ),
    ).rejects.toThrow('immutable');
  });

  it('rejects a parent Prompt version owned by another workspace', async () => {
    const projectA = await service.create(workspaceA, input);
    const projectB = await service.create(workspaceB, input);
    await expect(
      service.createPromptVersion(workspaceB, projectB.project._id.toString(), {
        content: '另一个工作区的新版本',
        parentVersionId: projectA.promptVersion!._id.toString(),
      }),
    ).rejects.toThrow('父 Prompt 版本不存在');
  });

  it('rejects mutation of Prompt snapshots but permits status transitions', async () => {
    const created = await service.create(workspaceA, input);
    const id = created.promptVersion!._id;

    await expect(
      promptModel.updateOne({ _id: id }, { $set: { content: '覆盖历史内容' } }),
    ).rejects.toThrow('immutable');
    await expect(
      promptModel.updateOne({ _id: id }, { $set: { status: 'baseline' } }),
    ).resolves.toMatchObject({ acknowledged: true });
    expect((await promptModel.findById(id))?.status).toBe('baseline');
  });

  it('rejects every knowledge-base snapshot update', async () => {
    const created = await service.create(workspaceA, input);
    await expect(
      knowledgeModel.updateOne(
        { _id: created.knowledgeBaseVersion!._id },
        { $set: { summary: 'changed' } },
      ),
    ).rejects.toThrow('immutable');
  });

  it('records an explicit finite-context truncation instead of implying all text was used', async () => {
    const oversized = await service.create(workspaceA, {
      ...input,
      knowledgeContent: '规则'.repeat(12_000),
    });
    expect(oversized.knowledgeBaseVersion?.truncated).toBe(true);
    expect(oversized.knowledgeBaseVersion?.injectedCharCount).toBe(20_000);
    expect(oversized.knowledgeBaseVersion?.originalCharCount).toBe(24_000);
    expect(oversized.knowledgeBaseVersion?.injectionNotice).toContain('仅向模型注入前');
  });

  it('freezes storage and injection truncation metadata in the immutable knowledge snapshot', async () => {
    const stored = '政策'.repeat(25_000);
    const created = await service.create(workspaceA, {
      ...input,
      name: '超长知识库商城',
      knowledgeContent: stored,
      knowledgeOriginalCharCount: 66_000,
    });
    expect(created.knowledgeBaseVersion?.content).toHaveLength(50_000);
    expect(created.knowledgeBaseVersion?.originalCharCount).toBe(66_000);
    expect(created.knowledgeBaseVersion?.storedCharCount).toBe(50_000);
    expect(created.knowledgeBaseVersion?.storageTruncated).toBe(true);
    expect(created.knowledgeBaseVersion?.injectedCharCount).toBe(20_000);
    expect(created.knowledgeBaseVersion?.truncated).toBe(true);
  });

  it('seeds exactly one ecommerce example per workspace', async () => {
    await Promise.all([
      service.ensureExampleProject(workspaceA),
      service.ensureExampleProject(workspaceA),
    ]);
    expect(await service.list(workspaceA)).toHaveLength(1);
    expect((await service.list(workspaceB)).filter((project) => !project.isDemo)).toHaveLength(0);
  });

  it('caps real projects per anonymous workspace without counting the read-only demo', async () => {
    await service.ensureExampleProject(workspaceA);
    for (let index = 1; index <= 5; index += 1) {
      await service.create(workspaceA, { ...input, name: `配额项目 ${index}` });
    }
    await expect(
      service.create(workspaceA, { ...input, name: '配额项目 6' }),
    ).rejects.toThrow('每个匿名工作区最多创建 5 个项目');
    expect((await service.list(workspaceA)).filter((project) => !project.isDemo)).toHaveLength(5);
  });
});


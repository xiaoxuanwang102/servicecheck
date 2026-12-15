import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import { OptimizationTask, OptimizationTaskDocument, OptimizationTaskSchema } from '../servicecheck-optimizations/optimization-task.schema';
import { KnowledgeBaseVersion, KnowledgeBaseVersionSchema } from '../servicecheck-projects/knowledge-base-version.schema';
import { PromptVersion, PromptVersionSchema } from '../servicecheck-projects/prompt-version.schema';
import { ServiceCheckProject, ServiceCheckProjectSchema } from '../servicecheck-projects/project.schema';
import { ServiceCheckProjectService } from '../servicecheck-projects/servicecheck-project.service';
import { BaselineEvaluation, BaselineEvaluationDocument, BaselineEvaluationSchema } from '../servicecheck-evaluations/baseline-evaluation.schema';
import { DemoExperienceService } from '../servicecheck-evaluations/demo-experience.service';
import { EvaluationCaseRun, EvaluationCaseRunDocument, EvaluationCaseRunSchema } from '../servicecheck-evaluations/evaluation-case-run.schema';

describe('ServiceCheck no-key demo experience', () => {
  let mongod: MongoMemoryServer;
  let module: TestingModule;
  let projects: ServiceCheckProjectService;
  let demos: DemoExperienceService;
  let evaluations: Model<BaselineEvaluationDocument>;
  let runs: Model<EvaluationCaseRunDocument>;
  let tasks: Model<OptimizationTaskDocument>;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    module = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongod.getUri()),
        MongooseModule.forFeature([
          { name: ServiceCheckProject.name, schema: ServiceCheckProjectSchema },
          { name: PromptVersion.name, schema: PromptVersionSchema },
          { name: KnowledgeBaseVersion.name, schema: KnowledgeBaseVersionSchema },
          { name: BaselineEvaluation.name, schema: BaselineEvaluationSchema },
          { name: EvaluationCaseRun.name, schema: EvaluationCaseRunSchema },
          { name: OptimizationTask.name, schema: OptimizationTaskSchema },
        ]),
      ],
      providers: [ServiceCheckProjectService, DemoExperienceService],
    }).compile();
    projects = module.get(ServiceCheckProjectService);
    demos = module.get(DemoExperienceService);
    evaluations = module.get(getModelToken(BaselineEvaluation.name));
    runs = module.get(getModelToken(EvaluationCaseRun.name));
    tasks = module.get(getModelToken(OptimizationTask.name));
    await Promise.all([
      evaluations.syncIndexes(),
      runs.syncIndexes(),
      tasks.syncIndexes(),
    ]);
  });

  afterAll(async () => {
    await module.close();
    await mongod.stop();
  });

  it('creates a complete read-only fixture once per workspace and keeps workspaces isolated', async () => {
    const workspaceA = new Types.ObjectId().toString();
    const workspaceB = new Types.ObjectId().toString();
    await Promise.all([
      projects.ensureExampleProject(workspaceA),
      projects.ensureExampleProject(workspaceB),
    ]);
    const [projectA] = await projects.list(workspaceA);
    const [projectB] = await projects.list(workspaceB);

    expect(projectA.isDemo).toBe(true);
    expect(projectB.isDemo).toBe(true);
    await Promise.all([
      demos.ensureForProject(workspaceA, projectA._id.toString()),
      demos.ensureForProject(workspaceA, projectA._id.toString()),
    ]);
    await demos.ensureForProject(workspaceA, projectA._id.toString());

    const workspaceAId = new Types.ObjectId(workspaceA);
    expect(await evaluations.countDocuments({ workspaceId: workspaceAId })).toBe(2);
    expect(await runs.countDocuments({ workspaceId: workspaceAId })).toBe(10);
    expect(await tasks.countDocuments({ workspaceId: workspaceAId })).toBe(1);

    const task = await tasks.findOne({ workspaceId: workspaceAId, isDemo: true });
    expect(task?.status).toBe('rejected');
    expect(task?.report).toMatchObject({
      counts: { fixed: 2, regression: 1, critical: 1 },
    });
    expect(task?.humanDecision?.note).toContain('补偿场景出现 Critical 退化');

    await expect(
      demos.ensureForProject(workspaceB, projectA._id.toString()),
    ).rejects.toThrow('项目不存在');
    expect(await evaluations.countDocuments({ workspaceId: new Types.ObjectId(workspaceB) })).toBe(0);
  });

  it('never exposes hidden demo transcripts through the product baseline response shape', async () => {
    const workspaceId = new Types.ObjectId().toString();
    await projects.ensureExampleProject(workspaceId);
    const [project] = await projects.list(workspaceId);
    await demos.ensureForProject(workspaceId, project._id.toString());
    const baseline = await evaluations.findOne({
      workspaceId: new Types.ObjectId(workspaceId),
      projectId: project._id,
      kind: 'baseline',
      isDemo: true,
    });
    const publicRuns = await runs.find({
      workspaceId: new Types.ObjectId(workspaceId),
      evaluationId: baseline!._id,
      visibility: 'public',
    });

    expect(publicRuns).toHaveLength(3);
    expect(JSON.stringify(publicRuns)).not.toContain('隐藏输入');
    expect(baseline?.summary?.hidden).toEqual({ total: 2, passed: 1, critical: 1 });
  });
});

import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  KnowledgeBaseVersion,
  KnowledgeBaseVersionSchema,
} from '../servicecheck-projects/knowledge-base-version.schema';
import { PromptVersion, PromptVersionSchema } from '../servicecheck-projects/prompt-version.schema';
import { ServiceCheckProjectModule } from '../servicecheck-projects/servicecheck-project.module';
import { TemporaryCredentialModule } from '../temporary-credentials/temporary-credential.module';
import { BaselineEvaluationController } from './baseline-evaluation.controller';
import { BaselineEvaluationProcessor } from './baseline-evaluation.processor';
import {
  BaselineEvaluation,
  BaselineEvaluationSchema,
} from './baseline-evaluation.schema';
import { BaselineEvaluationService, SERVICECHECK_BASELINE_QUEUE } from './baseline-evaluation.service';
import {
  EvaluationCaseRun,
  EvaluationCaseRunSchema,
} from './evaluation-case-run.schema';
import { EvaluationModelService } from './evaluation-model.service';
import {
  OptimizationTask,
  OptimizationTaskSchema,
} from '../servicecheck-optimizations/optimization-task.schema';
import { DemoExperienceService } from './demo-experience.service';
import { UserTestSessionModule } from '../servicecheck-user-tests/user-test-session.module';

@Module({
  imports: [
    TemporaryCredentialModule,
    ServiceCheckProjectModule,
    UserTestSessionModule,
    MongooseModule.forFeature([
      { name: BaselineEvaluation.name, schema: BaselineEvaluationSchema },
      { name: EvaluationCaseRun.name, schema: EvaluationCaseRunSchema },
      { name: PromptVersion.name, schema: PromptVersionSchema },
      { name: KnowledgeBaseVersion.name, schema: KnowledgeBaseVersionSchema },
      { name: OptimizationTask.name, schema: OptimizationTaskSchema },
    ]),
    BullModule.registerQueue({
      name: SERVICECHECK_BASELINE_QUEUE,
      defaultJobOptions: { attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
    }),
  ],
  controllers: [BaselineEvaluationController],
  providers: [BaselineEvaluationService, BaselineEvaluationProcessor, EvaluationModelService, DemoExperienceService],
  exports: [BaselineEvaluationService, DemoExperienceService],
})
export class BaselineEvaluationModule {}

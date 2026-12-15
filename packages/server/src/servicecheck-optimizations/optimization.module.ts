import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ServiceCheckProjectModule } from '../servicecheck-projects/servicecheck-project.module';
import { PromptVersion, PromptVersionSchema } from '../servicecheck-projects/prompt-version.schema';
import { TemporaryCredentialModule } from '../temporary-credentials/temporary-credential.module';
import { BaselineEvaluationModule } from '../servicecheck-evaluations/baseline-evaluation.module';
import { BaselineEvaluation, BaselineEvaluationSchema } from '../servicecheck-evaluations/baseline-evaluation.schema';
import { EvaluationCaseRun, EvaluationCaseRunSchema } from '../servicecheck-evaluations/evaluation-case-run.schema';
import { EvaluationModelService } from '../servicecheck-evaluations/evaluation-model.service';
import { OptimizationController } from './optimization.controller';
import { OptimizationProcessor } from './optimization.processor';
import { OptimizationService, SERVICECHECK_OPTIMIZATION_QUEUE } from './optimization.service';
import { OptimizationTask, OptimizationTaskSchema } from './optimization-task.schema';
import { UserTestSessionModule } from '../servicecheck-user-tests/user-test-session.module';

@Module({
  imports: [
    TemporaryCredentialModule,
    ServiceCheckProjectModule,
    BaselineEvaluationModule,
    UserTestSessionModule,
    MongooseModule.forFeature([
      { name: OptimizationTask.name, schema: OptimizationTaskSchema },
      { name: BaselineEvaluation.name, schema: BaselineEvaluationSchema },
      { name: EvaluationCaseRun.name, schema: EvaluationCaseRunSchema },
      { name: PromptVersion.name, schema: PromptVersionSchema },
    ]),
    BullModule.registerQueue({
      name: SERVICECHECK_OPTIMIZATION_QUEUE,
      defaultJobOptions: { attempts: 1, removeOnComplete: 100, removeOnFail: 100 },
    }),
  ],
  controllers: [OptimizationController],
  providers: [OptimizationService, OptimizationProcessor, EvaluationModelService],
})
export class OptimizationModule {}

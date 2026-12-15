import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserTestSession, UserTestSessionSchema } from './user-test-session.schema';
import { UserTestSessionController } from './user-test-session.controller';
import { UserTestSessionService } from './user-test-session.service';
import { ServiceCheckProject, ServiceCheckProjectSchema } from '../servicecheck-projects/project.schema';
import { BaselineEvaluation, BaselineEvaluationSchema } from '../servicecheck-evaluations/baseline-evaluation.schema';
import { OptimizationTask, OptimizationTaskSchema } from '../servicecheck-optimizations/optimization-task.schema';

@Module({
  imports: [MongooseModule.forFeature([
    { name: UserTestSession.name, schema: UserTestSessionSchema },
    { name: ServiceCheckProject.name, schema: ServiceCheckProjectSchema },
    { name: BaselineEvaluation.name, schema: BaselineEvaluationSchema },
    { name: OptimizationTask.name, schema: OptimizationTaskSchema },
  ])],
  controllers: [UserTestSessionController], providers: [UserTestSessionService], exports: [UserTestSessionService],
})
export class UserTestSessionModule {}

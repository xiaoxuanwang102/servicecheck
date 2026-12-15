import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Workspace,
  WorkspaceSchema,
  WorkspaceSession,
  WorkspaceSessionSchema,
} from './workspace.schema';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceGuard } from './workspace.guard';
import { WorkspaceSessionService } from './workspace-session.service';
import { ServiceCheckProjectModule } from '../servicecheck-projects/servicecheck-project.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Workspace.name, schema: WorkspaceSchema },
      { name: WorkspaceSession.name, schema: WorkspaceSessionSchema },
    ]),
    ServiceCheckProjectModule,
  ],
  controllers: [WorkspaceController],
  providers: [WorkspaceSessionService, WorkspaceGuard],
  exports: [WorkspaceSessionService, WorkspaceGuard],
})
export class WorkspaceModule {}


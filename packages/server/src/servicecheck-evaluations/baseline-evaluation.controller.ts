import { Controller, Get, Param, Post } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CurrentWorkspace, WorkspaceAccess } from '../workspace/workspace-request';
import { BaselineEvaluationService } from './baseline-evaluation.service';

@Public()
@Controller('servicecheck/projects/:projectId/baseline-evaluations')
export class BaselineEvaluationController {
  constructor(private readonly evaluations: BaselineEvaluationService) {}

  @Post()
  start(@CurrentWorkspace() workspace: WorkspaceAccess, @Param('projectId') projectId: string) {
    return this.evaluations.start(workspace.workspaceId, projectId);
  }

  @Get()
  list(@CurrentWorkspace() workspace: WorkspaceAccess, @Param('projectId') projectId: string) {
    return this.evaluations.list(workspace.workspaceId, projectId);
  }

  @Get(':evaluationId')
  get(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
    @Param('evaluationId') evaluationId: string,
  ) {
    return this.evaluations.get(workspace.workspaceId, projectId, evaluationId);
  }
}

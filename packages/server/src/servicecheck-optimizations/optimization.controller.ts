import { BadRequestException, Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CurrentWorkspace, WorkspaceAccess } from '../workspace/workspace-request';
import { OptimizationService } from './optimization.service';

@Public()
@Controller('servicecheck/projects/:projectId/optimization-tasks')
export class OptimizationController {
  constructor(private readonly optimizations: OptimizationService) {}

  @Post()
  start(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
    @Body() input: { baselineEvaluationId?: string; selectedCaseIds?: string[] },
  ) {
    return this.optimizations.start(workspace.workspaceId, projectId, input);
  }

  @Get()
  list(@CurrentWorkspace() workspace: WorkspaceAccess, @Param('projectId') projectId: string) {
    return this.optimizations.list(workspace.workspaceId, projectId);
  }

  @Get(':taskId')
  get(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
  ) {
    return this.optimizations.get(workspace.workspaceId, projectId, taskId);
  }

  @Get(':taskId/export')
  async exportTrace(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Query('format') requestedFormat: string | undefined,
    @Res() response: DownloadResponse,
  ) {
    const format = requestedFormat || 'json';
    if (format !== 'json' && format !== 'jsonl') {
      throw new BadRequestException('导出格式仅支持 JSON 或 JSONL');
    }
    const exported = await this.optimizations.exportTrace(
      workspace.workspaceId,
      projectId,
      taskId,
      format,
    );
    response.setHeader('Content-Type', exported.contentType);
    response.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    response.end(exported.body);
  }

  @Post(':taskId/decision')
  decide(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() input: { decision?: string; note?: string },
  ) {
    return this.optimizations.decide(workspace.workspaceId, projectId, taskId, input);
  }

  @Post(':taskId/regression')
  reviewAndRunRegression(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() input: { action?: string; editedPrompt?: string; note?: string },
  ) {
    return this.optimizations.reviewAndRunRegression(
      workspace.workspaceId,
      projectId,
      taskId,
      input,
    );
  }
}

interface DownloadResponse {
  setHeader(name: string, value: string): void;
  end(body: string): void;
}

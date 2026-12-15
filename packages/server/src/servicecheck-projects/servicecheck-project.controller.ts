import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CurrentWorkspace, WorkspaceAccess } from '../workspace/workspace-request';
import { CreateProjectInput, ServiceCheckProjectService } from './servicecheck-project.service';

@Public()
@Controller('servicecheck/projects')
export class ServiceCheckProjectController {
  constructor(private readonly projects: ServiceCheckProjectService) {}

  @Get()
  async list(@CurrentWorkspace() workspace: WorkspaceAccess) {
    return { projects: await this.projects.list(workspace.workspaceId) };
  }

  @Post()
  async create(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Body() input: CreateProjectInput,
  ) {
    return this.projects.create(workspace.workspaceId, input);
  }

  @Get(':projectId')
  async get(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.getById(workspace.workspaceId, projectId);
  }

  @Get(':projectId/prompt-versions')
  async promptVersions(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
  ) {
    return {
      promptVersions: await this.projects.listPromptVersions(
        workspace.workspaceId,
        projectId,
      ),
    };
  }

  @Post(':projectId/prompt-versions')
  async createPromptVersion(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
    @Body() input: { content: string; parentVersionId?: string; changeSummary?: string },
  ) {
    return {
      promptVersion: await this.projects.createPromptVersion(
        workspace.workspaceId,
        projectId,
        input,
      ),
    };
  }

  @Get(':projectId/knowledge-base-versions')
  async knowledgeVersions(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('projectId') projectId: string,
  ) {
    return {
      knowledgeBaseVersions: await this.projects.listKnowledgeVersions(
        workspace.workspaceId,
        projectId,
      ),
    };
  }
}


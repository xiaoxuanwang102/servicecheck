import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CurrentWorkspace, WorkspaceAccess } from '../workspace/workspace-request';
import { TemporaryCredentialService } from './temporary-credential.service';

@Public()
@Controller('servicecheck/credentials')
export class TemporaryCredentialController {
  constructor(private readonly credentials: TemporaryCredentialService) {}

  @Get()
  async statuses(@CurrentWorkspace() workspace: WorkspaceAccess) {
    return { credentials: await this.credentials.statuses(workspace.workspaceId) };
  }

  @Get(':provider')
  async status(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('provider') provider: string,
  ) {
    return { credential: await this.credentials.status(workspace.workspaceId, provider) };
  }

  @Put(':provider')
  async testAndStore(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('provider') provider: string,
    @Body() body: { apiKey?: string },
  ) {
    return {
      credential: await this.credentials.testAndStore(
        workspace.workspaceId,
        provider,
        body.apiKey || '',
      ),
    };
  }

  @Delete(':provider')
  async clear(
    @CurrentWorkspace() workspace: WorkspaceAccess,
    @Param('provider') provider: string,
  ) {
    await this.credentials.clear(workspace.workspaceId, provider);
    return { deleted: true };
  }
}


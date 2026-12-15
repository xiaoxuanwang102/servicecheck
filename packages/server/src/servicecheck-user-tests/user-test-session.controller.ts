import { BadRequestException, Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CurrentWorkspace, WorkspaceAccess } from '../workspace/workspace-request';
import { UserTestSessionService } from './user-test-session.service';

@Public()
@Controller('servicecheck/user-tests')
export class UserTestSessionController {
  constructor(private readonly userTests: UserTestSessionService) {}

  @Get() list(@CurrentWorkspace() workspace: WorkspaceAccess) { return this.userTests.list(workspace.workspaceId); }
  @Post() start(@CurrentWorkspace() workspace: WorkspaceAccess, @Body() input: { participantCode?: string; projectId?: string }) { return this.userTests.start(workspace.workspaceId, input.participantCode, input.projectId); }
  @Post(':id/actions') action(@CurrentWorkspace() workspace: WorkspaceAccess, @Param('id') id: string, @Body() input: { code?: string }) { return this.userTests.addAction(workspace.workspaceId, id, input.code); }
  @Post(':id/finish') finish(@CurrentWorkspace() workspace: WorkspaceAccess, @Param('id') id: string, @Body() input: { finalDecision?: string; feedback?: string; taskSucceeded?: boolean; hardestStep?: string; usabilityScore?: number; observerNotes?: string }) { return this.userTests.finish(workspace.workspaceId, id, input); }

  @Get('export/download')
  async download(@CurrentWorkspace() workspace: WorkspaceAccess, @Query('format') format: string | undefined, @Res() response: DownloadResponse) {
    if (format !== 'csv' && format !== 'json') throw new BadRequestException('导出格式仅支持 CSV 或 JSON。');
    const exported = await this.userTests.export(workspace.workspaceId, format);
    response.setHeader('Content-Type', exported.contentType);
    response.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    response.end(exported.body);
  }
}

interface DownloadResponse { setHeader(name: string, value: string): void; end(body: string): void; }

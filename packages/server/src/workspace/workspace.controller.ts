import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CurrentWorkspace, WorkspaceAccess } from './workspace-request';

@Public()
@Controller('workspace')
export class WorkspaceController {
  @Get()
  current(@CurrentWorkspace() access: WorkspaceAccess) {
    return {
      workspace: { id: access.workspaceId, anonymous: true },
      sessionExpiresAt: access.sessionExpiresAt.toISOString(),
      recoveryWarning: '清除浏览器 Cookie 后将无法重新认领此匿名工作区。',
    };
  }
}


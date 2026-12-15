import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface WorkspaceAccess {
  workspaceId: string;
  sessionExpiresAt: Date;
}

export type WorkspaceRequest = {
  workspace?: WorkspaceAccess;
  headers?: Record<string, string | string[] | undefined>;
  originalUrl?: string;
  url?: string;
};

export const CurrentWorkspace = createParamDecorator(
  (_data: unknown, context: ExecutionContext): WorkspaceAccess => {
    const access = context.switchToHttp().getRequest<WorkspaceRequest>().workspace;
    if (!access) throw new Error('Workspace guard did not attach a workspace');
    return access;
  },
);


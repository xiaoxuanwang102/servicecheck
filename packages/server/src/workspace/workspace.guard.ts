import {
  CanActivate,
  ExecutionContext,
  Injectable,
  HttpException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SERVICECHECK_DEV_SESSION_COOKIE,
  SERVICECHECK_SESSION_COOKIE,
  WORKSPACE_TTL_SECONDS,
} from './workspace.constants';
import { WorkspaceSessionService } from './workspace-session.service';
import type { WorkspaceRequest } from './workspace-request';
import { createHash } from 'node:crypto';
import { ServiceCheckGovernanceStore } from '../servicecheck-governance/governance.store';

function parseCookie(header: string | string[] | undefined, name: string): string | undefined {
  const value = Array.isArray(header) ? header.join(';') : header;
  if (!value) return undefined;
  for (const part of value.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return undefined;
}

@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(
    private readonly sessions: WorkspaceSessionService,
    private readonly config: ConfigService,
    @Optional() private readonly governance?: ServiceCheckGovernanceStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.sessions.isEnabled()) return true;

    const http = context.switchToHttp();
    const request = http.getRequest<WorkspaceRequest>();
    const response = http.getResponse<any>();
    const path = (request.originalUrl || request.url || '').split('?')[0];
    if (path === '/health' || path === '/health/live' || path === '/health/ready' || path.startsWith('/api/docs')) {
      return true;
    }

    const secure = this.config.get<string>('NODE_ENV') === 'production';
    const cookieName = secure
      ? SERVICECHECK_SESSION_COOKIE
      : SERVICECHECK_DEV_SESSION_COOKIE;
    const existing = parseCookie(request.headers?.cookie, cookieName);
    let access = await this.sessions.resolve(existing);
    const refreshExisting = Boolean(existing && access);

    const isBootstrap = path === '/api/v1/workspace';
    if (!access && isBootstrap) {
      if (this.governance) {
        const ip = String((request as any).ip || (request as any).socket?.remoteAddress || 'unknown');
        const ipHash = createHash('sha256').update(ip).digest('hex').slice(0, 24);
        const creation = await this.governance.consumeRateLimit(
          `workspace-create:${ipHash}`,
          Number(this.config.get<string>('SERVICECHECK_WORKSPACES_PER_IP_PER_DAY') || 5),
          24 * 60 * 60,
        );
        if (!creation.allowed) {
          response.setHeader('Retry-After', String(creation.retryAfterSeconds));
          throw new HttpException('该网络今天创建的匿名工作区已达上限，请明天再试', 429);
        }
      }
      const created = await this.sessions.create();
      access = created.access;
      const attributes = [
        `${cookieName}=${encodeURIComponent(created.cookieValue)}`,
        'HttpOnly',
        'SameSite=Lax',
        'Path=/',
        `Max-Age=${WORKSPACE_TTL_SECONDS}`,
        ...(secure ? ['Secure'] : []),
      ];
      response.append('Set-Cookie', attributes.join('; '));
    }

    if (!access) {
      throw new UnauthorizedException('匿名工作区尚未初始化，请刷新页面后重试');
    }
    request.workspace = access;

    // Fail closed until a legacy repository has been migrated to mandatory workspace filters.
    // New ServiceCheck route prefixes are added here only together with cross-workspace tests.
    const isWorkspaceMigratedRoute = path.startsWith(
      '/api/v1/servicecheck/credentials',
    ) || path.startsWith('/api/v1/servicecheck/projects')
      || path.startsWith('/api/v1/servicecheck/knowledge-files')
      || path.startsWith('/api/v1/servicecheck/dataset-sources')
      || path.startsWith('/api/v1/servicecheck/user-tests');
    if (!isBootstrap && !isWorkspaceMigratedRoute) {
      throw new ServiceUnavailableException(
        '该功能仍在进行工作区隔离改造，暂不可用',
      );
    }

    // Refresh a valid session cookie on activity so the 30-day policy is based on inactivity.
    if (refreshExisting && existing) {
      const attributes = [
        `${cookieName}=${encodeURIComponent(existing)}`,
        'HttpOnly',
        'SameSite=Lax',
        'Path=/',
        `Max-Age=${WORKSPACE_TTL_SECONDS}`,
        ...(secure ? ['Secure'] : []),
      ];
      response.append('Set-Cookie', attributes.join('; '));
    }
    return true;
  }
}


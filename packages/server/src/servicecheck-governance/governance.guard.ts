import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { ServiceCheckGovernanceStore } from './governance.store';

@Injectable()
export class ServiceCheckRateLimitGuard implements CanActivate {
  constructor(
    private readonly store: ServiceCheckGovernanceStore,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.config.get<string>('SERVICECHECK_MODE') !== 'true') return true;
    const http = context.switchToHttp();
    const request = http.getRequest<any>();
    const response = http.getResponse<any>();
    const path = String(request.originalUrl || request.url || '').split('?')[0];
    if (path === '/health' || path === '/health/live' || path === '/health/ready' || path.startsWith('/api/docs')) return true;
    if (path !== '/api/v1/workspace' && !path.startsWith('/api/v1/servicecheck/')) return true;

    const ipHash = createHash('sha256').update(this.clientIp(request)).digest('hex').slice(0, 24);
    const ip = await this.store.consumeRateLimit(
      `ip:${ipHash}`,
      this.number('SERVICECHECK_IP_REQUESTS_PER_MINUTE', 120),
      60,
    );
    if (!ip.allowed) this.reject(response, ip.retryAfterSeconds, '访问过于频繁，请稍后再试');

    if (request.workspace?.workspaceId) {
      const workspace = await this.store.consumeRateLimit(
        `workspace:${request.workspace.workspaceId}`,
        this.number('SERVICECHECK_WORKSPACE_REQUESTS_PER_MINUTE', 300),
        60,
      );
      if (!workspace.allowed) {
        this.reject(response, workspace.retryAfterSeconds, '当前工作区操作过于频繁，请稍后再试');
      }
      response.setHeader('X-RateLimit-Remaining', String(Math.min(ip.remaining, workspace.remaining)));
    } else {
      response.setHeader('X-RateLimit-Remaining', String(ip.remaining));
    }
    return true;
  }

  private reject(response: any, retryAfterSeconds: number, message: string): never {
    response.setHeader('Retry-After', String(retryAfterSeconds));
    throw new HttpException(message, 429);
  }

  private clientIp(request: any): string {
    return String(request.ip || request.socket?.remoteAddress || 'unknown');
  }

  private number(key: string, fallback: number): number {
    const value = Number(this.config.get<string>(key) || fallback);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  }
}

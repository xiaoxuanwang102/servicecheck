import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { BootstrapService } from '../bootstrap/bootstrap.service';
import { ServiceCheckGovernanceStore } from '../servicecheck-governance/governance.store';

// Read version from package.json at startup
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pkg = require('../../package.json');

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly bootstrapService: BootstrapService,
    @InjectConnection() private readonly mongo: Connection,
    private readonly governance: ServiceCheckGovernanceStore,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Health check' })
  check() {
    return this.live();
  }

  @Get('live')
  @ApiOperation({ summary: 'Process liveness check' })
  live() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: pkg.version || '0.1.0',
      initialized: true,
      seeded: this.bootstrapService.isSeeded,
    };
  }

  @Get('ready')
  @ApiOperation({ summary: 'MongoDB and Redis readiness check' })
  async ready() {
    try {
      if (!this.mongo.db) throw new Error('mongo unavailable');
      await this.withTimeout(this.mongo.db.admin().ping(), 2_000);
      if (!await this.withTimeout(this.governance.ping(), 2_000)) {
        throw new Error('redis unavailable');
      }
      return {
        status: 'ready',
        timestamp: new Date().toISOString(),
        dependencies: { mongodb: 'ok', redis: 'ok', queue: 'ok' },
      };
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        message: '服务依赖尚未就绪，请稍后重试',
      });
    }
  }

  private async withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<T>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('dependency timeout')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

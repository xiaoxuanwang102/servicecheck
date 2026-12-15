import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisConnection } from 'bullmq';
import { CONFIG_DEFAULTS } from '../config/env.validation';

export type TaskReservationResult = 'acquired' | 'workspace_busy' | 'global_busy' | 'daily_quota';

@Injectable()
export class ServiceCheckGovernanceStore implements OnModuleDestroy {
  private readonly connection: RedisConnection;

  constructor(private readonly config: ConfigService) {
    const url = new URL(config.get<string>('REDIS_URL') || CONFIG_DEFAULTS.REDIS_URL);
    const dbPath = url.pathname.replace(/^\//, '');
    this.connection = new RedisConnection({
      host: url.hostname || 'localhost',
      port: Number(url.port) || 6379,
      ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
      ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
      ...(dbPath ? { db: Number(dbPath) } : {}),
      ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    }, { shared: false, blocking: false });
    // RedisConnection is an EventEmitter. Without an error listener, a transient Redis outage
    // terminates the Node process before /health/ready can report 503 and recover.
    this.connection.on('error', () => undefined);
  }

  private async client(): Promise<any> {
    return this.connection.client;
  }

  async consumeRateLimit(scope: string, limit: number, windowSeconds: number) {
    const key = `servicecheck:rate:${scope}`;
    const result = await (await this.client()).eval(
      `local current = redis.call('INCR', KEYS[1])
       if current == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
       local ttl = redis.call('TTL', KEYS[1])
       return {current, ttl}`,
      1,
      key,
      String(windowSeconds),
    ) as [number, number];
    return {
      allowed: Number(result[0]) <= limit,
      remaining: Math.max(0, limit - Number(result[0])),
      retryAfterSeconds: Math.max(1, Number(result[1])),
    };
  }

  async reserveTask(workspaceId: string, taskId: string): Promise<TaskReservationResult> {
    const now = Date.now();
    const leaseMs = this.number('SERVICECHECK_TASK_LEASE_SECONDS', 60 * 60) * 1000;
    const globalLimit = this.number('SERVICECHECK_GLOBAL_TASK_CONCURRENCY', 4);
    const dailyLimit = this.number('SERVICECHECK_DAILY_TASK_LIMIT', 10);
    const day = new Date(now).toISOString().slice(0, 10);
    const result = Number(await (await this.client()).eval(
      `redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', ARGV[1])
       if redis.call('EXISTS', KEYS[1]) == 1 then return 1 end
       if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[3]) then return 2 end
       local used = tonumber(redis.call('GET', KEYS[3]) or '0')
       if used >= tonumber(ARGV[4]) then return 3 end
       redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[5], 'NX')
       redis.call('ZADD', KEYS[2], tonumber(ARGV[1]) + tonumber(ARGV[5]), ARGV[2])
       local next = redis.call('INCR', KEYS[3])
       if next == 1 then redis.call('EXPIRE', KEYS[3], 172800) end
       return 0`,
      3,
      `servicecheck:task:workspace:${workspaceId}`,
      'servicecheck:task:active',
      `servicecheck:task:daily:${workspaceId}:${day}`,
      String(now),
      taskId,
      String(globalLimit),
      String(dailyLimit),
      String(leaseMs),
    ));
    return (['acquired', 'workspace_busy', 'global_busy', 'daily_quota'] as const)[result] || 'global_busy';
  }

  async releaseTask(workspaceId: string, taskId: string): Promise<void> {
    await (await this.client()).eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]) end
       redis.call('ZREM', KEYS[2], ARGV[1])
       return 1`,
      2,
      `servicecheck:task:workspace:${workspaceId}`,
      'servicecheck:task:active',
      taskId,
    );
  }

  async deleteWorkspaceKeys(workspaceId: string): Promise<void> {
    const client = await this.client();
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(
        cursor,
        'MATCH',
        `servicecheck:*${workspaceId}*`,
        'COUNT',
        100,
      ) as [string, string[]];
      cursor = next;
      if (keys.length) await client.del(...keys);
    } while (cursor !== '0');
  }

  async ping(): Promise<boolean> {
    return (await (await this.client()).ping()) === 'PONG';
  }

  async onModuleDestroy(): Promise<void> {
    await this.connection.close();
  }

  private number(key: string, fallback: number): number {
    const value = Number(this.config.get<string>(key) || fallback);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  }
}

import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisConnection } from 'bullmq';
import { CONFIG_DEFAULTS } from '../config/env.validation';

export abstract class CredentialStore {
  abstract set(key: string, value: string, ttlSeconds: number): Promise<void>;
  abstract get(key: string): Promise<string | null>;
  abstract ttl(key: string): Promise<number>;
  abstract delete(key: string): Promise<void>;
}

@Injectable()
export class RedisCredentialStore extends CredentialStore implements OnModuleDestroy {
  private readonly connection: RedisConnection;

  constructor(config: ConfigService) {
    super();
    const url = new URL(config.get<string>('REDIS_URL') || CONFIG_DEFAULTS.REDIS_URL);
    const dbPath = url.pathname.replace(/^\//, '');
    this.connection = new RedisConnection(
      {
        host: url.hostname || 'localhost',
        port: Number(url.port) || 6379,
        ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
        ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
        ...(dbPath ? { db: Number(dbPath) } : {}),
        ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
      },
      { shared: false, blocking: false },
    );
    // Keep the API process alive during a transient Redis outage. Callers still receive a failed
    // operation and readiness reports 503; ioredis reconnects when the dependency returns.
    this.connection.on('error', () => undefined);
  }

  private async client(): Promise<any> {
    return this.connection.client;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    const client = await this.client();
    await client.set(key, value, 'EX', ttlSeconds);
  }

  async get(key: string): Promise<string | null> {
    return (await this.client()).get(key);
  }

  async ttl(key: string): Promise<number> {
    return (await this.client()).ttl(key);
  }

  async delete(key: string): Promise<void> {
    await (await this.client()).del(key);
  }

  async onModuleDestroy(): Promise<void> {
    await this.connection.close();
  }
}


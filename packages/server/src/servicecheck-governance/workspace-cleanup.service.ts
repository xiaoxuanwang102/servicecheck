import { InjectConnection } from '@nestjs/mongoose';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Connection, Types } from 'mongoose';
import { ServiceCheckGovernanceStore } from './governance.store';

const WORKSPACE_CHILD_COLLECTIONS = [
  'servicecheck_projects',
  'servicecheck_prompt_versions',
  'servicecheck_knowledge_base_versions',
  'servicecheck_baseline_evaluations',
  'servicecheck_evaluation_case_runs',
  'servicecheck_optimization_tasks',
] as const;

@Injectable()
export class WorkspaceCleanupService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WorkspaceCleanupService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly store: ServiceCheckGovernanceStore,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get<string>('SERVICECHECK_MODE') !== 'true') return;
    const seconds = this.number('SERVICECHECK_CLEANUP_INTERVAL_SECONDS', 60 * 60);
    this.timer = setInterval(() => void this.runCleanup().catch((error) => {
      this.logger.error('匿名工作区清理失败', error instanceof Error ? error.stack : String(error));
    }), seconds * 1000);
    this.timer.unref();
    void this.runCleanup().catch((error) => {
      this.logger.error('匿名工作区首次清理失败', error instanceof Error ? error.stack : String(error));
    });
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runCleanup(now = new Date()): Promise<number> {
    const workspaces = this.connection.collection('servicecheck_workspaces');
    const expired = await workspaces.find({ cleanupAt: { $lte: now } }, { projection: { _id: 1 } }).toArray();
    const expiredIds = expired.map((item) => item._id as Types.ObjectId);
    const referencedIds = new Map<string, Types.ObjectId>();
    for (const collection of [...WORKSPACE_CHILD_COLLECTIONS, 'servicecheck_workspace_sessions']) {
      const values = await this.connection.collection(collection).distinct('workspaceId');
      for (const value of values) {
        const id = String(value);
        if (Types.ObjectId.isValid(id)) referencedIds.set(id, new Types.ObjectId(id));
      }
    }
    const referenced = [...referencedIds.values()];
    const existing = referenced.length
      ? await workspaces.find({ _id: { $in: referenced } }, { projection: { _id: 1 } }).toArray()
      : [];
    const existingSet = new Set(existing.map((item) => item._id.toString()));
    const orphanIds = referenced.filter((id) => !existingSet.has(id.toString()));
    const ids = [...new Map([...expiredIds, ...orphanIds].map((id) => [id.toString(), id])).values()];
    if (!ids.length) return 0;
    for (const collection of WORKSPACE_CHILD_COLLECTIONS) {
      await this.connection.collection(collection).deleteMany({ workspaceId: { $in: ids } });
    }
    await this.connection.collection('servicecheck_workspace_sessions').deleteMany({ workspaceId: { $in: ids } });
    for (const id of ids) await this.store.deleteWorkspaceKeys(id.toString());
    await workspaces.deleteMany({ _id: { $in: ids }, cleanupAt: { $lte: now } });
    this.logger.log(`清理 ${ids.length} 个过期或孤立的匿名工作区数据集`);
    return ids.length;
  }

  private number(key: string, fallback: number): number {
    const value = Number(this.config.get<string>(key) || fallback);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  }
}

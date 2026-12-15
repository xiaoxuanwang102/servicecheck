import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Workspace,
  WorkspaceDocument,
  WorkspaceSession,
  WorkspaceSessionDocument,
} from './workspace.schema';
import {
  hashSessionToken,
  newSessionToken,
  signSessionToken,
  verifySignedSessionToken,
} from './session-token';
import { WORKSPACE_TTL_SECONDS } from './workspace.constants';
import type { WorkspaceAccess } from './workspace-request';
import { ServiceCheckProjectService } from '../servicecheck-projects/servicecheck-project.service';

const LOCAL_ONLY_SECRET = 'servicecheck-local-development-session-secret-v1';

@Injectable()
export class WorkspaceSessionService {
  private readonly logger = new Logger(WorkspaceSessionService.name);

  constructor(
    @InjectModel(Workspace.name)
    private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(WorkspaceSession.name)
    private readonly sessionModel: Model<WorkspaceSessionDocument>,
    private readonly config: ConfigService,
    private readonly projects: ServiceCheckProjectService,
  ) {}

  isEnabled(): boolean {
    return this.config.get<string>('SERVICECHECK_MODE') === 'true';
  }

  private secret(): string {
    return this.config.get<string>('SERVICECHECK_SESSION_SECRET') || LOCAL_ONLY_SECRET;
  }

  async create(): Promise<{ access: WorkspaceAccess; cookieValue: string }> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + WORKSPACE_TTL_SECONDS * 1000);
    const workspace = await this.workspaceModel.create({
      lastAccessAt: now,
      cleanupAt: expiresAt,
    });
    const token = newSessionToken();
    await this.projects.ensureExampleProject(workspace._id.toString());
    await this.sessionModel.create({
      workspaceId: workspace._id,
      tokenHash: hashSessionToken(token),
      expiresAt,
    });
    this.logger.log(`Created anonymous workspace ${workspace._id.toString()}`);
    return {
      access: { workspaceId: workspace._id.toString(), sessionExpiresAt: expiresAt },
      cookieValue: signSessionToken(token, this.secret()),
    };
  }

  async resolve(cookieValue: string | undefined): Promise<WorkspaceAccess | null> {
    if (!cookieValue) return null;
    const token = verifySignedSessionToken(cookieValue, this.secret());
    if (!token) return null;

    const now = new Date();
    const session = await this.sessionModel.findOne({
      tokenHash: hashSessionToken(token),
      revokedAt: { $exists: false },
      expiresAt: { $gt: now },
    });
    if (!session) return null;

    const cleanupAt = new Date(now.getTime() + WORKSPACE_TTL_SECONDS * 1000);
    const workspace = await this.workspaceModel.findOneAndUpdate(
      { _id: session.workspaceId },
      { $set: { lastAccessAt: now, cleanupAt } },
      { new: true },
    );
    if (!workspace) return null;

    // Sliding expiry: an actively used workspace must not become unreachable merely because the
    // original 30-day cookie window elapsed. Cleanup is based on 30 days of inactivity.
    await this.sessionModel.updateOne(
      { _id: session._id },
      { $set: { expiresAt: cleanupAt } },
    );

    return {
      workspaceId: (session.workspaceId as Types.ObjectId).toString(),
      sessionExpiresAt: cleanupAt,
    };
  }
}


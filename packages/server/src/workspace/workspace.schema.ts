import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'servicecheck_workspaces' })
export class Workspace {
  @Prop({ type: Date, required: true })
  lastAccessAt!: Date;

  /** Mongo TTL removes abandoned anonymous workspaces after 30 days. */
  @Prop({ type: Date, required: true })
  cleanupAt!: Date;
}

export type WorkspaceDocument = Workspace & Document<Types.ObjectId>;
export const WorkspaceSchema = SchemaFactory.createForClass(Workspace);
WorkspaceSchema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0 });

WorkspaceSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

@Schema({ timestamps: true, collection: 'servicecheck_workspace_sessions' })
export class WorkspaceSession {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  workspaceId!: Types.ObjectId;

  /** SHA-256 of the random token. The browser token itself is never persisted. */
  @Prop({ type: String, required: true, unique: true })
  tokenHash!: string;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date })
  revokedAt?: Date;
}

export type WorkspaceSessionDocument = WorkspaceSession & Document<Types.ObjectId>;
export const WorkspaceSessionSchema = SchemaFactory.createForClass(WorkspaceSession);
WorkspaceSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
WorkspaceSessionSchema.index({ workspaceId: 1, revokedAt: 1 });


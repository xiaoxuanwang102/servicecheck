import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'servicecheck_knowledge_base_versions' })
export class KnowledgeBaseVersion {
  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  projectId!: Types.ObjectId;

  @Prop({ type: Number, required: true, immutable: true })
  version!: number;

  @Prop({ type: String, required: true, immutable: true })
  sourceName!: string;

  @Prop({ type: String, required: true, immutable: true })
  mimeType!: string;

  @Prop({ type: String, required: true, immutable: true })
  content!: string;

  /** Exact context injected into model calls; may be a visible prefix of `content`. */
  @Prop({ type: String, required: true, immutable: true })
  injectionContent!: string;

  @Prop({ type: Number, required: true, immutable: true })
  originalCharCount!: number;

  @Prop({ type: Number, required: true, immutable: true })
  storedCharCount!: number;

  @Prop({ type: Boolean, required: true, immutable: true })
  storageTruncated!: boolean;

  @Prop({ type: String, required: true, immutable: true })
  storageNotice!: string;

  @Prop({ type: Number, required: true, immutable: true })
  injectedCharCount!: number;

  @Prop({ type: Boolean, required: true, immutable: true })
  truncated!: boolean;

  @Prop({ type: String, required: true, immutable: true })
  injectionNotice!: string;

  @Prop({ type: String, required: true, immutable: true })
  contentHash!: string;

  @Prop({ type: String, required: true, immutable: true })
  summary!: string;

  @Prop({ type: String, default: '', immutable: true })
  changeSummary!: string;
}

export type KnowledgeBaseVersionDocument = KnowledgeBaseVersion & Document<Types.ObjectId>;
export const KnowledgeBaseVersionSchema = SchemaFactory.createForClass(KnowledgeBaseVersion);
KnowledgeBaseVersionSchema.index(
  { workspaceId: 1, projectId: 1, version: 1 },
  { unique: true },
);

for (const hook of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne'] as const) {
  KnowledgeBaseVersionSchema.pre(hook, function (next) {
    next(new Error('Knowledge-base versions are immutable'));
  });
}

KnowledgeBaseVersionSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    ret.projectId = ret.projectId?.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.workspaceId;
    return ret;
  },
});


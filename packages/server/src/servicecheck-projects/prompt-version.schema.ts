import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type PromptVersionStatus =
  | 'draft'
  | 'baseline'
  | 'candidate'
  | 'accepted'
  | 'rejected'
  | 'archived';

export type PromptVersionSource = 'user' | 'optimizer' | 'user_edit';

@Schema({ timestamps: true, collection: 'servicecheck_prompt_versions' })
export class PromptVersion {
  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  projectId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, immutable: true })
  parentVersionId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, immutable: true })
  sourceOptimizationTaskId?: Types.ObjectId;

  @Prop({ type: Number, required: true, immutable: true })
  version!: number;

  @Prop({ type: String, required: true, immutable: true })
  content!: string;

  @Prop({ type: String, required: true, immutable: true })
  contentHash!: string;

  @Prop({ type: String, enum: ['user', 'optimizer', 'user_edit'], immutable: true })
  source!: PromptVersionSource;

  @Prop({ type: String, default: '', immutable: true })
  changeSummary!: string;

  @Prop({
    type: String,
    enum: ['draft', 'baseline', 'candidate', 'accepted', 'rejected', 'archived'],
    default: 'draft',
  })
  status!: PromptVersionStatus;

  @Prop({ type: Types.ObjectId, required: true, immutable: true })
  knowledgeBaseVersionId!: Types.ObjectId;

  @Prop({ type: Object, required: true, immutable: true })
  modelConfigSnapshot!: Record<string, unknown>;

  @Prop({ type: Object, required: true, immutable: true })
  evaluationConfigSnapshot!: Record<string, unknown>;
}

export type PromptVersionDocument = PromptVersion & Document<Types.ObjectId>;
export const PromptVersionSchema = SchemaFactory.createForClass(PromptVersion);
PromptVersionSchema.index({ workspaceId: 1, projectId: 1, version: 1 }, { unique: true });
PromptVersionSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 });

const IMMUTABLE_PROMPT_FIELDS = new Set([
  'workspaceId',
  'projectId',
  'parentVersionId',
  'sourceOptimizationTaskId',
  'version',
  'content',
  'contentHash',
  'source',
  'changeSummary',
  'knowledgeBaseVersionId',
  'modelConfigSnapshot',
  'evaluationConfigSnapshot',
]);

function rejectImmutablePromptUpdate(this: any, next: (error?: Error) => void) {
  const update = this.getUpdate?.() ?? {};
  const touched = [
    ...Object.keys(update),
    ...Object.keys(update.$set ?? {}),
    ...Object.keys(update.$unset ?? {}),
    ...Object.keys(update.$rename ?? {}),
  ];
  const field = touched.find((key) => IMMUTABLE_PROMPT_FIELDS.has(key));
  if (field) return next(new Error(`Prompt version field "${field}" is immutable`));
  next();
}

PromptVersionSchema.pre('updateOne', rejectImmutablePromptUpdate);
PromptVersionSchema.pre('updateMany', rejectImmutablePromptUpdate);
PromptVersionSchema.pre('findOneAndUpdate', rejectImmutablePromptUpdate);
PromptVersionSchema.pre('replaceOne', function (next) {
  next(new Error('Prompt versions cannot be replaced'));
});

PromptVersionSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    ret.projectId = ret.projectId?.toString();
    if (ret.parentVersionId) ret.parentVersionId = ret.parentVersionId.toString();
    if (ret.sourceOptimizationTaskId) ret.sourceOptimizationTaskId = ret.sourceOptimizationTaskId.toString();
    ret.knowledgeBaseVersionId = ret.knowledgeBaseVersionId?.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.workspaceId;
    return ret;
  },
});


import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { EvaluationUsageSummary } from './usage-metrics';

export type BaselineEvaluationStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'completed_with_errors'
  | 'failed';

@Schema({ timestamps: true, collection: 'servicecheck_baseline_evaluations' })
export class BaselineEvaluation {
  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: String, enum: ['baseline', 'regression'], default: 'baseline', immutable: true })
  kind!: 'baseline' | 'regression';

  @Prop({ type: String, enum: ['baseline', 'target_gate', 'full_regression'], default: 'baseline', immutable: true })
  stage!: 'baseline' | 'target_gate' | 'full_regression';

  @Prop({ type: [String], default: [], immutable: true })
  targetCaseIds!: string[];

  @Prop({ type: Types.ObjectId, immutable: true })
  parentGateEvaluationId?: Types.ObjectId;

  @Prop({ type: Boolean, default: false, immutable: true })
  isDemo!: boolean;

  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  projectId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, immutable: true })
  promptVersionId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, immutable: true })
  knowledgeBaseVersionId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, immutable: true })
  baselineEvaluationId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, immutable: true })
  optimizationTaskId?: Types.ObjectId;

  @Prop({ type: String, required: true, immutable: true })
  testSetVersion!: string;

  @Prop({ type: Object, required: true, immutable: true })
  frozenConfig!: Record<string, unknown>;

  @Prop({
    type: String,
    enum: ['queued', 'running', 'completed', 'completed_with_errors', 'failed'],
    default: 'queued',
    index: true,
  })
  status!: BaselineEvaluationStatus;

  /** Unique partial index below makes the one-active-task-per-workspace rule race-safe. */
  @Prop({ type: Boolean, default: true })
  active!: boolean;

  @Prop({ type: Object, default: null })
  summary?: {
    total: number;
    completed: number;
    passed: number;
    failed: number;
    incomplete: number;
    critical: number;
    passRate: number;
    public: { total: number; passed: number; critical: number };
    hidden: { total: number; passed: number; critical: number };
    metrics?: {
      all: EvaluationUsageSummary;
      public: EvaluationUsageSummary;
      hidden: EvaluationUsageSummary;
    };
  };

  @Prop({ type: String })
  errorMessage?: string;

  @Prop({ type: Date })
  startedAt?: Date;

  @Prop({ type: Date })
  completedAt?: Date;
}

export type BaselineEvaluationDocument = BaselineEvaluation & Document<Types.ObjectId>;
export const BaselineEvaluationSchema = SchemaFactory.createForClass(BaselineEvaluation);
BaselineEvaluationSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 });
BaselineEvaluationSchema.index({ workspaceId: 1, status: 1 });
BaselineEvaluationSchema.index(
  { workspaceId: 1, projectId: 1, kind: 1, isDemo: 1 },
  { unique: true, partialFilterExpression: { isDemo: true } },
);
BaselineEvaluationSchema.index(
  { workspaceId: 1, active: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

BaselineEvaluationSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    ret.projectId = ret.projectId?.toString();
    ret.promptVersionId = ret.promptVersionId?.toString();
    ret.knowledgeBaseVersionId = ret.knowledgeBaseVersionId?.toString();
    if (ret.baselineEvaluationId) ret.baselineEvaluationId = ret.baselineEvaluationId.toString();
    if (ret.optimizationTaskId) ret.optimizationTaskId = ret.optimizationTaskId.toString();
    if (ret.parentGateEvaluationId) ret.parentGateEvaluationId = ret.parentGateEvaluationId.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.workspaceId;
    delete ret.active;
    return ret;
  },
});

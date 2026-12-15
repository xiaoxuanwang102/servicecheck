import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type OptimizationTaskStatus =
  | 'queued'
  | 'optimizing'
  | 'waiting_pre_review'
  | 'regression_queued'
  | 'regression_running'
  | 'target_gate_failed'
  | 'regression_failed'
  | 'awaiting_decision'
  | 'accepted'
  | 'rejected'
  | 'failed';

@Schema({ timestamps: true, collection: 'servicecheck_optimization_tasks' })
export class OptimizationTask {
  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  projectId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, immutable: true })
  baselineEvaluationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, immutable: true })
  baselinePromptVersionId!: Types.ObjectId;

  @Prop({ type: Boolean, default: false, immutable: true })
  isDemo!: boolean;

  @Prop({ type: [String], required: true, immutable: true })
  selectedCaseIds!: string[];

  @Prop({
    type: String,
    enum: ['queued', 'optimizing', 'waiting_pre_review', 'regression_queued', 'regression_running', 'target_gate_failed', 'regression_failed', 'awaiting_decision', 'accepted', 'rejected', 'failed'],
    default: 'queued',
    index: true,
  })
  status!: OptimizationTaskStatus;

  @Prop({ type: Boolean, default: true })
  active!: boolean;

  @Prop({ type: Types.ObjectId })
  candidatePromptVersionId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId })
  regressionEvaluationId?: Types.ObjectId;

  @Prop({ type: Array, default: [] })
  regressionRounds!: Array<{
    round: number;
    candidatePromptVersionId: string;
    evaluationId: string;
    fullEvaluationId?: string;
    trigger: 'automatic' | 'pre_review_confirmed' | 'human_edit';
    note: string;
    editDiff?: { added: string[]; removed: string[]; changedCharRatio: number };
    targetGate?: {
      status: 'pending' | 'passed' | 'failed';
      caseIds: string[];
      passed: number;
      total: number;
      critical: number;
      incomplete: number;
    };
    status: 'queued' | 'running' | 'completed' | 'failed';
    createdAt: string;
  }>;

  @Prop({ type: String })
  changeSummary?: string;

  @Prop({ type: String })
  diagnosis?: string;

  @Prop({ type: String, enum: ['low', 'high'] })
  riskLevel?: 'low' | 'high';

  @Prop({ type: [String], default: [] })
  riskReasons!: string[];

  @Prop({ type: Object })
  promptDiff?: { added: string[]; removed: string[]; changedCharRatio: number };

  /** No raw provider response: structured counters plus response hash/length only. */
  @Prop({ type: Object })
  optimizerTelemetry?: Record<string, unknown>;

  /** Structured decisions and evidence references only; never claimed as hidden chain-of-thought. */
  @Prop({ type: Array, default: [] })
  trajectory!: Array<{
    step: string;
    at: string;
    inputRefs: string[];
    decision: string;
    outputRefs: string[];
  }>;

  @Prop({ type: Object })
  report?: Record<string, unknown>;

  @Prop({ type: Object })
  humanDecision?: {
    decision: 'accepted' | 'rejected';
    note: string;
    decidedAt: string;
  };

  @Prop({ type: String })
  errorMessage?: string;
}

export type OptimizationTaskDocument = OptimizationTask & Document<Types.ObjectId>;
export const OptimizationTaskSchema = SchemaFactory.createForClass(OptimizationTask);
OptimizationTaskSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 });
OptimizationTaskSchema.index(
  { workspaceId: 1, projectId: 1, isDemo: 1 },
  { unique: true, partialFilterExpression: { isDemo: true } },
);
OptimizationTaskSchema.index(
  { workspaceId: 1, active: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

OptimizationTaskSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    ret.projectId = ret.projectId?.toString();
    ret.baselineEvaluationId = ret.baselineEvaluationId?.toString();
    ret.baselinePromptVersionId = ret.baselinePromptVersionId?.toString();
    if (ret.candidatePromptVersionId) ret.candidatePromptVersionId = ret.candidatePromptVersionId.toString();
    if (ret.regressionEvaluationId) ret.regressionEvaluationId = ret.regressionEvaluationId.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.workspaceId;
    delete ret.active;
    return ret;
  },
});

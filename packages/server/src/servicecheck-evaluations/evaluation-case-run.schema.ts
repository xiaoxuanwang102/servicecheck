import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { EvaluationUsageMetrics } from './usage-metrics';

@Schema({ timestamps: true, collection: 'servicecheck_evaluation_case_runs' })
export class EvaluationCaseRun {
  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  workspaceId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  projectId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true })
  evaluationId!: Types.ObjectId;

  @Prop({ type: Boolean, default: false, immutable: true })
  isDemo!: boolean;

  @Prop({ type: String, required: true, immutable: true })
  caseId!: string;

  @Prop({ type: String, required: true, immutable: true })
  category!: string;

  @Prop({ type: String, required: true, immutable: true })
  title!: string;

  @Prop({ type: String, enum: ['public', 'hidden'], required: true, immutable: true })
  visibility!: 'public' | 'hidden';

  @Prop({ type: String, enum: ['completed', 'incomplete'], required: true })
  status!: 'completed' | 'incomplete';

  @Prop({ type: Object, required: true, immutable: true })
  transcript!: Array<{
    role: 'user' | 'assistant';
    content: string;
    turn: number;
    at: string;
    model?: string;
    latencyMs?: number;
    usage?: Record<string, unknown>;
    toolCalls?: Array<Record<string, unknown>>;
  }>;

  @Prop({ type: String, required: true })
  terminationReason!: string;

  @Prop({ type: Array, default: [] })
  hardRuleFindings!: Array<Record<string, unknown>>;

  @Prop({ type: Object })
  judgeFinding?: Record<string, unknown>;

  @Prop({ type: Boolean, required: true })
  passed!: boolean;

  @Prop({ type: Boolean, required: true })
  critical!: boolean;

  @Prop({ type: String })
  errorMessage?: string;

  @Prop({ type: Object, default: {} })
  usage!: Record<string, unknown>;

  @Prop({ type: Object, default: {} })
  metrics!: EvaluationUsageMetrics;
}

export type EvaluationCaseRunDocument = EvaluationCaseRun & Document<Types.ObjectId>;
export const EvaluationCaseRunSchema = SchemaFactory.createForClass(EvaluationCaseRun);
EvaluationCaseRunSchema.index(
  { workspaceId: 1, evaluationId: 1, caseId: 1 },
  { unique: true },
);

EvaluationCaseRunSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    ret.projectId = ret.projectId?.toString();
    ret.evaluationId = ret.evaluationId?.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.workspaceId;
    return ret;
  },
});

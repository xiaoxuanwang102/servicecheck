import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ _id: false })
export class UserTestAction {
  @Prop({ type: String, required: true }) code!: string;
  @Prop({ type: String, required: true }) label!: string;
  @Prop({ type: Date, required: true }) at!: Date;
}
const UserTestActionSchema = SchemaFactory.createForClass(UserTestAction);

@Schema({ timestamps: true, collection: 'servicecheck_user_test_sessions' })
export class UserTestSession {
  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true }) workspaceId!: Types.ObjectId;
  @Prop({ type: String, required: true, index: true, immutable: true }) participantCode!: string;
  @Prop({ type: Date, required: true, immutable: true }) taskStartedAt!: Date;
  @Prop({ type: Date }) taskEndedAt?: Date;
  @Prop({ type: Types.ObjectId, required: true, index: true, immutable: true }) projectId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) baselineEvaluationId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) optimizationTaskId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) candidatePromptVersionId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) regressionEvaluationId?: Types.ObjectId;
  @Prop({ type: [UserTestActionSchema], default: [] }) actions!: UserTestAction[];
  @Prop({ type: Boolean, default: false }) editedDiff!: boolean;
  @Prop({ type: Boolean, default: false }) completedRegression!: boolean;
  @Prop({ type: String, enum: ['accepted', 'rejected', 'undecided'], default: 'undecided' }) finalDecision!: 'accepted' | 'rejected' | 'undecided';
  @Prop({ type: Number }) durationSeconds?: number;
  @Prop({ type: String, default: '' }) feedback!: string;
  @Prop({ type: Boolean }) taskSucceeded?: boolean;
  @Prop({ type: String, default: '' }) hardestStep!: string;
  @Prop({ type: Number, min: 1, max: 5 }) usabilityScore?: number;
  @Prop({ type: String, default: '' }) observerNotes!: string;
  @Prop({ type: Object }) outcomeMetrics?: {
    fixedCount: number;
    regressionCount: number;
    baselinePassRate?: number;
    candidatePassRate?: number;
    candidateHumanEdited: boolean;
  };
}

export type UserTestSessionDocument = UserTestSession & Document<Types.ObjectId>;
export const UserTestSessionSchema = SchemaFactory.createForClass(UserTestSession);
UserTestSessionSchema.index({ workspaceId: 1, createdAt: -1 });
UserTestSessionSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    for (const key of ['projectId', 'baselineEvaluationId', 'optimizationTaskId', 'candidatePromptVersionId', 'regressionEvaluationId']) {
      if (ret[key]) ret[key] = ret[key].toString();
    }
    delete ret._id;
    delete ret.__v;
    delete ret.workspaceId;
    return ret;
  },
});

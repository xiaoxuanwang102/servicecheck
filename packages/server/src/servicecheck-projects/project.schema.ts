import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import type { CredentialProvider } from '../temporary-credentials/credential.types';
import type { EndpointProfile } from '../temporary-credentials/provider-registry';

export type ProjectStatus = 'active' | 'archived';

@Schema({ timestamps: true, collection: 'servicecheck_projects' })
export class ServiceCheckProject {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  workspaceId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ default: '' })
  description!: string;

  @Prop({ type: String, enum: ['active', 'archived'], default: 'active' })
  status!: ProjectStatus;

  @Prop({ type: String })
  templateKey?: string;

  @Prop({ type: Boolean, default: false })
  isDemo!: boolean;

  @Prop({ type: Object, required: true })
  modelConfig!: {
    provider: CredentialProvider;
    endpointProfile: EndpointProfile;
    model: string;
    temperature: number;
    maxTokens: number;
  };

  @Prop({ type: Object, required: true })
  evaluationConfig!: {
    judgeProvider: CredentialProvider;
    judgeEndpointProfile: EndpointProfile;
    judgeModel: string;
    rubricVersion: string;
    hardRuleVersion: string;
  };

  @Prop({ type: Types.ObjectId })
  currentPromptVersionId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId })
  currentKnowledgeBaseVersionId?: Types.ObjectId;

  @Prop({ type: Number, default: 0 })
  promptVersionCounter!: number;

  @Prop({ type: Number, default: 0 })
  knowledgeBaseVersionCounter!: number;
}

export type ServiceCheckProjectDocument = ServiceCheckProject & Document<Types.ObjectId>;
export const ServiceCheckProjectSchema = SchemaFactory.createForClass(ServiceCheckProject);
ServiceCheckProjectSchema.index({ workspaceId: 1, name: 1 }, { unique: true });
ServiceCheckProjectSchema.index(
  { workspaceId: 1, templateKey: 1 },
  { unique: true, partialFilterExpression: { templateKey: { $type: 'string' } } },
);

ServiceCheckProjectSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc: unknown, ret: Record<string, any>) => {
    ret.id = ret._id?.toString();
    if (ret.currentPromptVersionId) ret.currentPromptVersionId = ret.currentPromptVersionId.toString();
    if (ret.currentKnowledgeBaseVersionId) {
      ret.currentKnowledgeBaseVersionId = ret.currentKnowledgeBaseVersionId.toString();
    }
    delete ret._id;
    delete ret.__v;
    delete ret.workspaceId;
    delete ret.promptVersionCounter;
    delete ret.knowledgeBaseVersionCounter;
    return ret;
  },
});


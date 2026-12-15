import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  KnowledgeBaseVersion,
  KnowledgeBaseVersionSchema,
} from './knowledge-base-version.schema';
import { PromptVersion, PromptVersionSchema } from './prompt-version.schema';
import { ServiceCheckProject, ServiceCheckProjectSchema } from './project.schema';
import { ServiceCheckProjectController } from './servicecheck-project.controller';
import { ServiceCheckProjectService } from './servicecheck-project.service';
import { KnowledgeFileController } from './knowledge-file.controller';
import { KnowledgeFileService } from './knowledge-file.service';
import { KnowledgeUploadErrorInterceptor } from './knowledge-upload-error.interceptor';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ServiceCheckProject.name, schema: ServiceCheckProjectSchema },
      { name: PromptVersion.name, schema: PromptVersionSchema },
      { name: KnowledgeBaseVersion.name, schema: KnowledgeBaseVersionSchema },
    ]),
  ],
  controllers: [ServiceCheckProjectController, KnowledgeFileController],
  providers: [ServiceCheckProjectService, KnowledgeFileService, KnowledgeUploadErrorInterceptor],
  exports: [ServiceCheckProjectService],
})
export class ServiceCheckProjectModule {}


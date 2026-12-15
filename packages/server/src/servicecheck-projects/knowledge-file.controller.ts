import { Controller, Post, UploadedFile, UseFilters, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Public } from '../auth/public.decorator';
import {
  KnowledgeFileService,
  MAX_KNOWLEDGE_FILE_BYTES,
  UploadedKnowledgeFile,
} from './knowledge-file.service';
import { KnowledgeUploadErrorInterceptor } from './knowledge-upload-error.interceptor';
import { KnowledgeUploadExceptionFilter } from './knowledge-upload-exception.filter';

@Public()
@Controller('servicecheck/knowledge-files')
export class KnowledgeFileController {
  constructor(private readonly files: KnowledgeFileService) {}

  @Post('parse')
  @UseFilters(KnowledgeUploadExceptionFilter)
  @UseInterceptors(
    KnowledgeUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_KNOWLEDGE_FILE_BYTES, files: 1 },
    }),
  )
  parse(@UploadedFile() file: UploadedKnowledgeFile | undefined) {
    return this.files.parse(file);
  }
}

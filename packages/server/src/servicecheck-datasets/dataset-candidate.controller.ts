import { Controller, Get, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Public } from '../auth/public.decorator';
import { DatasetCandidateService } from './dataset-candidate.service';

interface UploadedDatasetFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Public()
@Controller('servicecheck/dataset-sources')
export class DatasetCandidateController {
  constructor(private readonly datasets: DatasetCandidateService) {}

  @Get()
  sources() {
    return { sources: this.datasets.listSources() };
  }

  @Get('candidates')
  candidates(
    @Query('sourceId') sourceId?: string,
    @Query('language') language?: string,
    @Query('intent') intent?: string,
    @Query('limit') limit?: string,
  ) {
    return this.datasets.listCandidates({ sourceId, language, intent, limit: limit ? Number(limit) : undefined });
  }

  @Post('preview-upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  previewUpload(@UploadedFile() file?: UploadedDatasetFile) {
    return this.datasets.parseUpload(file);
  }
}

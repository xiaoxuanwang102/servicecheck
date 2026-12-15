import { Module } from '@nestjs/common';
import { DatasetCandidateController } from './dataset-candidate.controller';
import { DatasetCandidateService } from './dataset-candidate.service';

@Module({
  controllers: [DatasetCandidateController],
  providers: [DatasetCandidateService],
  exports: [DatasetCandidateService],
})
export class DatasetCandidateModule {}

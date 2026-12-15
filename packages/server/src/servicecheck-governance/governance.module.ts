import { Global, Module } from '@nestjs/common';
import { ServiceCheckGovernanceStore } from './governance.store';
import { WorkspaceCleanupService } from './workspace-cleanup.service';

@Global()
@Module({
  providers: [ServiceCheckGovernanceStore, WorkspaceCleanupService],
  exports: [ServiceCheckGovernanceStore],
})
export class ServiceCheckGovernanceModule {}

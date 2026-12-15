import { Module } from '@nestjs/common';
import { CredentialCipherService } from './credential-cipher.service';
import { CredentialStore, RedisCredentialStore } from './credential.store';
import { ProviderKeyVerifierService } from './provider-key-verifier.service';
import { TemporaryCredentialController } from './temporary-credential.controller';
import { TemporaryCredentialService } from './temporary-credential.service';

@Module({
  controllers: [TemporaryCredentialController],
  providers: [
    CredentialCipherService,
    ProviderKeyVerifierService,
    TemporaryCredentialService,
    { provide: CredentialStore, useClass: RedisCredentialStore },
  ],
  exports: [TemporaryCredentialService],
})
export class TemporaryCredentialModule {}


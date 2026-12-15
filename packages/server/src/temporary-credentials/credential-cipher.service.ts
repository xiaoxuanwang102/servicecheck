import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CredentialProvider } from './credential.types';

const LOCAL_ONLY_ENCRYPTION_KEY = 'servicecheck-local-development-credential-key-v1';

export interface EncryptedCredentialEnvelope {
  version: 1;
  algorithm: 'A256GCM';
  iv: string;
  ciphertext: string;
  authTag: string;
  last4: string;
  createdAt: string;
}

@Injectable()
export class CredentialCipherService {
  constructor(private readonly config: ConfigService) {}

  private key(): Buffer {
    const configured = this.config.get<string>('SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY');
    if (configured) {
      const decoded = Buffer.from(configured, 'base64');
      if (decoded.length !== 32) {
        throw new Error('SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY must decode to 32 bytes');
      }
      return decoded;
    }
    // Local-only deterministic fallback. Production validation rejects a missing key.
    return createHash('sha256').update(LOCAL_ONLY_ENCRYPTION_KEY).digest();
  }

  encrypt(
    workspaceId: string,
    provider: CredentialProvider,
    apiKey: string,
  ): EncryptedCredentialEnvelope {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    cipher.setAAD(Buffer.from(this.aad(workspaceId, provider)));
    const ciphertext = Buffer.concat([
      cipher.update(apiKey, 'utf8'),
      cipher.final(),
    ]);
    return {
      version: 1,
      algorithm: 'A256GCM',
      iv: iv.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      authTag: cipher.getAuthTag().toString('base64'),
      last4: apiKey.slice(-4),
      createdAt: new Date().toISOString(),
    };
  }

  decrypt(
    workspaceId: string,
    provider: CredentialProvider,
    envelope: EncryptedCredentialEnvelope,
  ): string {
    if (envelope.version !== 1 || envelope.algorithm !== 'A256GCM') {
      throw new Error('Unsupported credential envelope');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key(),
      Buffer.from(envelope.iv, 'base64'),
    );
    decipher.setAAD(Buffer.from(this.aad(workspaceId, provider)));
    decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  private aad(workspaceId: string, provider: CredentialProvider): string {
    return `servicecheck:${workspaceId}:${provider}:credential:v1`;
  }
}


import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import {
  hashSessionToken,
  signSessionToken,
  verifySignedSessionToken,
} from '../workspace/session-token';
import { inWorkspace } from '../workspace/workspace-isolation';
import { WorkspaceSessionService } from '../workspace/workspace-session.service';
import { WorkspaceGuard } from '../workspace/workspace.guard';

describe('ServiceCheck workspace security', () => {
  const secret = 'a-secure-test-secret-that-is-long-enough';

  it('signs a random token and rejects tampering', () => {
    const signed = signSessionToken('opaque-token', secret);
    expect(verifySignedSessionToken(signed, secret)).toBe('opaque-token');
    expect(verifySignedSessionToken(`${signed}x`, secret)).toBeNull();
  });

  it('uses a one-way fixed-length token hash', () => {
    const hash = hashSessionToken('opaque-token');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain('opaque-token');
  });

  it('builds a workspace filter callers cannot override', () => {
    const workspaceId = new Types.ObjectId().toString();
    expect(inWorkspace(workspaceId, { workspaceId: new Types.ObjectId() } as any)).toEqual({
      $and: [
        { workspaceId: new Types.ObjectId(workspaceId) },
        expect.objectContaining({ workspaceId: expect.any(Types.ObjectId) }),
      ],
    });
    expect(() => inWorkspace('not-an-object-id')).toThrow(BadRequestException);
  });

  it('persists only the token hash when creating a session', async () => {
    const workspaceId = new Types.ObjectId();
    const workspaceModel = {
      create: jest.fn().mockResolvedValue({ _id: workspaceId }),
    };
    const sessionModel = { create: jest.fn() };
    const config = {
      get: jest.fn((key: string) =>
        key === 'SERVICECHECK_SESSION_SECRET' ? secret : undefined,
      ),
    } as unknown as ConfigService;
    const service = new WorkspaceSessionService(
      workspaceModel as any,
      sessionModel as any,
      config,
      { ensureExampleProject: jest.fn() } as any,
    );

    const result = await service.create();
    const stored = sessionModel.create.mock.calls[0][0];
    const rawToken = verifySignedSessionToken(result.cookieValue, secret)!;

    expect(stored.workspaceId).toBe(workspaceId);
    expect(stored.tokenHash).toBe(hashSessionToken(rawToken));
    expect(JSON.stringify(stored)).not.toContain(rawToken);
    expect(result.access.workspaceId).toBe(workspaceId.toString());
  });

  it('fails closed for a legacy route that has not been workspace-migrated', async () => {
    const access = {
      workspaceId: new Types.ObjectId().toString(),
      sessionExpiresAt: new Date(Date.now() + 60_000),
    };
    const sessions = {
      isEnabled: () => true,
      resolve: jest.fn().mockResolvedValue(access),
    };
    const config = {
      get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'development' : undefined)),
    } as unknown as ConfigService;
    const guard = new WorkspaceGuard(sessions as any, config);
    const request = {
      originalUrl: '/api/v1/prompts',
      headers: { cookie: 'servicecheck_session=signed' },
    };
    const response = { append: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as any;

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 503 });
    expect(request).toHaveProperty('workspace', access);
  });

  it('replaces an invalid bootstrap cookie instead of appending the invalid value again', async () => {
    const access = {
      workspaceId: new Types.ObjectId().toString(),
      sessionExpiresAt: new Date(Date.now() + 60_000),
    };
    const sessions = {
      isEnabled: () => true,
      resolve: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ access, cookieValue: 'new-signed-cookie' }),
    };
    const config = {
      get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'development' : undefined)),
    } as unknown as ConfigService;
    const guard = new WorkspaceGuard(sessions as any, config);
    const request = {
      originalUrl: '/api/v1/workspace',
      headers: { cookie: 'servicecheck_session=invalid-old-cookie' },
    };
    const response = { append: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as any;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(response.append).toHaveBeenCalledTimes(1);
    expect(response.append.mock.calls[0][1]).toContain('new-signed-cookie');
    expect(response.append.mock.calls[0][1]).not.toContain('invalid-old-cookie');
  });

  it('sets a production host cookie with HttpOnly, Secure and SameSite=Lax', async () => {
    const access = {
      workspaceId: new Types.ObjectId().toString(),
      sessionExpiresAt: new Date(Date.now() + 60_000),
    };
    const sessions = {
      isEnabled: () => true,
      resolve: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ access, cookieValue: 'production-signed-cookie' }),
    };
    const config = {
      get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'production' : undefined)),
    } as unknown as ConfigService;
    const guard = new WorkspaceGuard(sessions as any, config);
    const request = {
      originalUrl: '/api/v1/workspace',
      headers: {},
      ip: '203.0.113.9',
    };
    const response = { append: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as any;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    const cookie = response.append.mock.calls[0][1] as string;
    expect(cookie).toContain('__Host-servicecheck_session=production-signed-cookie');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Domain=');
  });

  it('limits anonymous workspace creation by IP before allocating storage', async () => {
    const sessions = {
      isEnabled: () => true,
      resolve: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
    };
    const config = {
      get: jest.fn((key: string) => key === 'NODE_ENV' ? 'development' : undefined),
    } as unknown as ConfigService;
    const governance = {
      consumeRateLimit: jest.fn().mockResolvedValue({ allowed: false, retryAfterSeconds: 600 }),
    };
    const guard = new WorkspaceGuard(sessions as any, config, governance as any);
    const response = { append: jest.fn(), setHeader: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ originalUrl: '/api/v1/workspace', headers: {}, ip: '203.0.113.8' }),
        getResponse: () => response,
      }),
    } as any;

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 429 });
    expect(sessions.create).not.toHaveBeenCalled();
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '600');
  });
});


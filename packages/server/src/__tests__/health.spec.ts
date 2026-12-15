import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from '../health/health.controller';
import { BootstrapService } from '../bootstrap/bootstrap.service';
import { getConnectionToken } from '@nestjs/mongoose';
import { ServiceCheckGovernanceStore } from '../servicecheck-governance/governance.store';

describe('HealthController', () => {
  let controller: HealthController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: BootstrapService,
          useValue: { isSeeded: true },
        },
        {
          provide: getConnectionToken(),
          useValue: { db: { admin: () => ({ ping: jest.fn().mockResolvedValue({ ok: 1 }) }) } },
        },
        {
          provide: ServiceCheckGovernanceStore,
          useValue: { ping: jest.fn().mockResolvedValue(true) },
        },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('should return status ok', () => {
    const result = controller.check();
    expect(result.status).toBe('ok');
    expect(result.timestamp).toBeDefined();
    expect(result.version).toBeDefined();
    expect(result.initialized).toBe(true);
    expect(result.seeded).toBe(true);
  });

  it('should return a valid ISO timestamp', () => {
    const result = controller.check();
    const date = new Date(result.timestamp);
    expect(date.toISOString()).toBe(result.timestamp);
  });

  it('reports ready only after MongoDB and Redis respond', async () => {
    await expect(controller.ready()).resolves.toMatchObject({
      status: 'ready',
      dependencies: { mongodb: 'ok', redis: 'ok', queue: 'ok' },
    });
  });

  it('fails readiness when MongoDB is unavailable', async () => {
    const unavailable = new HealthController(
      { isSeeded: true } as BootstrapService,
      { db: { admin: () => ({ ping: jest.fn().mockRejectedValue(new Error('mongo down')) }) } } as never,
      { ping: jest.fn().mockResolvedValue(true) } as never,
    );
    await expect(unavailable.ready()).rejects.toMatchObject({ status: 503 });
  });

  it('fails readiness when Redis is unavailable', async () => {
    const unavailable = new HealthController(
      { isSeeded: true } as BootstrapService,
      { db: { admin: () => ({ ping: jest.fn().mockResolvedValue({ ok: 1 }) }) } } as never,
      { ping: jest.fn().mockRejectedValue(new Error('redis down')) } as never,
    );
    await expect(unavailable.ready()).rejects.toMatchObject({ status: 503 });
  });
});

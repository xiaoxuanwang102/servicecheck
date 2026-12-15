import { Types } from 'mongoose';
import { ServiceCheckRateLimitGuard } from '../servicecheck-governance/governance.guard';
import { WorkspaceCleanupService } from '../servicecheck-governance/workspace-cleanup.service';

describe('ServiceCheck public-demo governance', () => {
  it('enforces both IP and workspace request limits with user-readable recovery headers', async () => {
    const consumeRateLimit = jest.fn()
      .mockResolvedValueOnce({ allowed: true, remaining: 19, retryAfterSeconds: 30 })
      .mockResolvedValueOnce({ allowed: true, remaining: 49, retryAfterSeconds: 30 });
    const config = { get: jest.fn((key: string) => key === 'SERVICECHECK_MODE' ? 'true' : undefined) };
    const guard = new ServiceCheckRateLimitGuard({ consumeRateLimit } as any, config as any);
    const response = { setHeader: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          originalUrl: '/api/v1/servicecheck/projects',
          ip: '203.0.113.10',
          workspace: { workspaceId: new Types.ObjectId().toString() },
        }),
        getResponse: () => response,
      }),
    } as any;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(consumeRateLimit).toHaveBeenCalledTimes(2);
    expect(response.setHeader).toHaveBeenCalledWith('X-RateLimit-Remaining', '19');

    consumeRateLimit.mockReset();
    consumeRateLimit.mockResolvedValue({ allowed: false, remaining: 0, retryAfterSeconds: 42 });
    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 429 });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '42');
  });

  it('cascades an expired workspace through all ServiceCheck collections and Redis', async () => {
    const workspaceId = new Types.ObjectId();
    const calls: Array<{ collection: string; filter: unknown }> = [];
    const collections = new Map<string, any>();
    const collection = (name: string) => {
      if (!collections.has(name)) {
        collections.set(name, {
          find: jest.fn().mockReturnValue({
            toArray: jest.fn().mockResolvedValue(name === 'servicecheck_workspaces' ? [{ _id: workspaceId }] : []),
          }),
          distinct: jest.fn().mockResolvedValue([]),
          deleteMany: jest.fn(async (filter) => {
            calls.push({ collection: name, filter });
            return { deletedCount: 1 };
          }),
        });
      }
      return collections.get(name);
    };
    const store = { deleteWorkspaceKeys: jest.fn().mockResolvedValue(undefined) };
    const service = new WorkspaceCleanupService(
      { collection } as any,
      store as any,
      { get: jest.fn() } as any,
    );

    await expect(service.runCleanup(new Date('2026-12-07T00:00:00.000Z'))).resolves.toBe(1);
    expect(calls.map((item) => item.collection)).toEqual(expect.arrayContaining([
      'servicecheck_projects',
      'servicecheck_prompt_versions',
      'servicecheck_knowledge_base_versions',
      'servicecheck_baseline_evaluations',
      'servicecheck_evaluation_case_runs',
      'servicecheck_optimization_tasks',
      'servicecheck_workspace_sessions',
      'servicecheck_workspaces',
    ]));
    expect(store.deleteWorkspaceKeys).toHaveBeenCalledWith(workspaceId.toString());
  });
});

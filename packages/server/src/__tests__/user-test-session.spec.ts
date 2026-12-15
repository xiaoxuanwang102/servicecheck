import { Types } from 'mongoose';
import { UserTestSessionService } from '../servicecheck-user-tests/user-test-session.service';

describe('ServiceCheck local user-test records', () => {
  const workspaceId = new Types.ObjectId().toString();
  const projectId = new Types.ObjectId().toString();

  it('starts with an anonymous participant code and rejects personal-looking identifiers', async () => {
    const model = { create: jest.fn().mockImplementation((value) => value) };
    const service = new UserTestSessionService(model as any);
    await expect(service.start(workspaceId, 'P-001', projectId)).resolves.toEqual(expect.objectContaining({ participantCode: 'P-001', projectId: expect.any(Types.ObjectId) }));
    await expect(service.start(workspaceId, '张三', projectId)).rejects.toThrow('不要填写姓名、邮箱或手机号');
  });

  it('scopes actions to the current workspace and marks Diff/regression milestones', async () => {
    const updated = { id: new Types.ObjectId().toString() };
    const model = { findOneAndUpdate: jest.fn().mockResolvedValue(updated) };
    const service = new UserTestSessionService(model as any);
    const id = new Types.ObjectId().toString();
    await service.addAction(workspaceId, id, 'viewed_failure');
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: expect.any(Types.ObjectId), workspaceId: new Types.ObjectId(workspaceId) }),
      expect.objectContaining({ $push: expect.any(Object) }),
      { new: true },
    );
    await expect(service.addAction(workspaceId, id, 'edited_diff')).rejects.toThrow('必须由真实业务流程自动记录');
  });

  it('binds real business identifiers and automatic Diff/regression events', async () => {
    const model = { findOneAndUpdate: jest.fn().mockResolvedValue({}) };
    const service = new UserTestSessionService(model as any);
    const refs = {
      baselineEvaluationId: new Types.ObjectId().toString(), optimizationTaskId: new Types.ObjectId().toString(),
      candidatePromptVersionId: new Types.ObjectId().toString(), regressionEvaluationId: new Types.ObjectId().toString(),
    };
    await service.recordBusinessEvent(workspaceId, projectId, 'edited_diff', refs);
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: new Types.ObjectId(workspaceId), projectId: new Types.ObjectId(projectId) }),
      expect.objectContaining({ $set: expect.objectContaining({ editedDiff: true, regressionEvaluationId: expect.any(Types.ObjectId) }) }),
      expect.objectContaining({ new: true }),
    );
  });

  it('requires a real completed regression before accepting or rejecting', async () => {
    const session = {
      _id: new Types.ObjectId(), workspaceId: new Types.ObjectId(workspaceId), projectId: new Types.ObjectId(projectId),
      taskStartedAt: new Date(), actions: [], editedDiff: false, completedRegression: false,
      finalDecision: 'undecided', feedback: '', save: jest.fn(),
    };
    const model = { findOne: jest.fn().mockResolvedValue(session) };
    const service = new UserTestSessionService(model as any);
    await expect(service.finish(workspaceId, session._id.toString(), {
      finalDecision: 'rejected', feedback: '', taskSucceeded: false, hardestStep: '回归', usabilityScore: 3,
    })).rejects.toThrow('必须在本次测试中真实完成回归');
  });

  it('exports safe CSV/JSON without workspace identifiers or secrets', async () => {
    const rows = [{
      participantCode: 'P-001', taskStartedAt: new Date('2026-12-14T10:00:00Z'),
      taskEndedAt: new Date('2026-12-14T10:05:00Z'), durationSeconds: 300,
      actions: [{ code: 'edited_diff', label: '编辑 Prompt Diff', at: new Date('2026-12-14T10:03:00Z') }],
      projectId: new Types.ObjectId(projectId),
      editedDiff: true, completedRegression: true, finalDecision: 'rejected', feedback: '发现退化后拒绝',
      workspaceId, apiKey: 'must-never-export', hiddenCaseText: 'must-never-export',
    }];
    const query = { sort: jest.fn().mockResolvedValue(rows) };
    const model = { find: jest.fn().mockReturnValue(query) };
    const service = new UserTestSessionService(model as any);
    for (const format of ['json', 'csv'] as const) {
      const exported = await service.export(workspaceId, format);
      expect(exported.body).toContain('P-001');
      expect(exported.body).not.toContain(workspaceId);
      expect(exported.body).not.toContain('must-never-export');
      expect(exported.body).toContain(format === 'csv' ? 'fixed_count' : 'outcomeMetrics');
    }
  });
});

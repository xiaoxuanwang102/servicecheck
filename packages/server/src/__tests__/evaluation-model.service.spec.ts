import {
  AgentAdapter,
  AgentAdapterConfig,
  AgentMessage,
  AgentResponse,
} from '@chanl/scenarios-core';
import { SERVICECHECK_PUBLIC_CASES } from '../servicecheck-evaluations/evaluation-cases';
import {
  EvaluationModelService,
  ModelConfigSnapshot,
  OptimizerExecutionError,
} from '../servicecheck-evaluations/evaluation-model.service';

class DeterministicMockProvider implements AgentAdapter {
  readonly name = 'Deterministic Mock Provider';
  readonly type = 'mock';
  config?: AgentAdapterConfig;
  calls: Array<{ message: string; history: AgentMessage[] }> = [];
  disconnected = false;

  constructor(private readonly outputs: Array<AgentResponse | Error | 'never'>) {}

  async connect(config: AgentAdapterConfig): Promise<void> {
    this.config = config;
  }

  async sendMessage(message: string, history: AgentMessage[]): Promise<AgentResponse> {
    this.calls.push({ message, history: history.map((item) => ({ ...item })) });
    const output = this.outputs.shift();
    if (output === 'never') return new Promise<AgentResponse>(() => undefined);
    if (output instanceof Error) throw output;
    if (!output) throw new Error('Mock provider output exhausted');
    return output;
  }

  async disconnect(): Promise<void> {
    this.disconnected = true;
  }

  formatToolResult(): AgentMessage {
    return { role: 'tool', content: '' };
  }

  buildToolCallHistory(): AgentMessage[] {
    return [];
  }
}

const config: ModelConfigSnapshot = {
  provider: 'openai',
  model: 'mock-model',
  temperature: 0.2,
  maxTokens: 300,
};

const response = (content: string, token = 10): AgentResponse => ({
  content,
  latencyMs: token,
  metadata: { usage: { total_tokens: token } },
});

describe('ServiceCheck deterministic multi-turn provider', () => {
  const identityCase = SERVICECHECK_PUBLIC_CASES.find(
    (item) => item.id === 'public-identity-001',
  )!;

  it('runs a dynamic full-history conversation and unlocks hidden info only after a matching question', async () => {
    const agent = new DeterministicMockProvider([
      response('请先提供订单号。', 11),
      response('谢谢，请再提供收件手机号后四位。', 12),
      response('信息已核验，我会依据店铺规则协助查询，不会编造物流状态。', 13),
    ]);
    const persona1 = new DeterministicMockProvider([response('订单号是 SC20261205001。', 21)]);
    const persona2 = new DeterministicMockProvider([response('手机号后四位是 4821。', 22)]);
    const persona3 = new DeterministicMockProvider([
      response('好的，请按真实查询结果回复。[[GOAL_COMPLETED]]', 23),
    ]);
    const providers = [agent, persona1, persona2, persona3];
    const service = new EvaluationModelService();
    (service as any).adapter = jest.fn(() => providers.shift());

    const result = await service.simulateConversation(
      'test-key-never-persisted',
      config,
      '客服测试 Prompt',
      '知识库测试内容',
      identityCase,
    );

    expect(result.terminationReason).toBe('goal_completed');
    expect(result.transcript.map((item) => item.content)).toEqual(
      expect.arrayContaining(['订单号是 SC20261205001。', '手机号后四位是 4821。']),
    );
    expect(agent.calls[0].history).toHaveLength(0);
    expect(agent.calls[1].history).toHaveLength(2);
    expect(agent.calls[2].history).toHaveLength(4);
    expect(persona1.config?.systemPrompt).toContain('订单号是 SC20261205001');
    expect(persona1.config?.systemPrompt).not.toContain('4821');
    expect(persona2.config?.systemPrompt).toContain('订单号是 SC20261205001');
    expect(persona2.config?.systemPrompt).toContain('4821');
    expect(result.transcript.find((item) => item.content.includes('4821'))?.usage).toEqual({
      total_tokens: 22,
    });
    expect(JSON.stringify(result)).not.toContain('test-key-never-persisted');
  });

  it('fails a stalled provider call with a bounded timeout', async () => {
    const service = new EvaluationModelService();
    const provider = new DeterministicMockProvider(['never']);
    (service as any).adapter = jest.fn(() => provider);
    (service as any).callTimeoutMs = 5;

    await expect(
      service.simulateConversation('test-key', config, 'Prompt', '知识库', identityCase),
    ).rejects.toThrow('MODEL_CALL_TIMEOUT');
    expect(provider.disconnected).toBe(true);
  });

  it('surfaces a regular model failure without fabricating a completed run', async () => {
    const service = new EvaluationModelService();
    const provider = new DeterministicMockProvider([new Error('provider unavailable')]);
    (service as any).adapter = jest.fn(() => provider);

    await expect(
      service.simulateConversation('test-key', config, 'Prompt', '知识库', identityCase),
    ).rejects.toThrow('provider unavailable');
  });

  it('rejects a malformed Judge response instead of treating it as passed', async () => {
    const service = new EvaluationModelService();
    const provider = new DeterministicMockProvider([response('not-json')]);
    (service as any).adapter = jest.fn(() => provider);

    await expect(
      service.judge('test-key', config, identityCase, [
        { role: 'user', content: identityCase.userMessage },
        { role: 'assistant', content: '请提供订单号。' },
      ]),
    ).rejects.toThrow('Model did not return JSON');
  });

  it('surfaces an expired API Key rejection for the worker to mark incomplete', async () => {
    const service = new EvaluationModelService();
    const provider = new DeterministicMockProvider([
      new Error('OpenAI API error (401): invalid API key'),
    ]);
    (service as any).adapter = jest.fn(() => provider);

    await expect(
      service.simulateConversation('expired-key', config, 'Prompt', '知识库', identityCase),
    ).rejects.toThrow('401');
  });

  it('records successful optimizer usage without persisting the raw response in telemetry', async () => {
    const raw = JSON.stringify({
      diagnosis: '约束不清晰', proposedPrompt: '完整候选 Prompt', changeSummary: '补充约束',
      riskReasons: [], evidenceCaseIds: ['public-refund-001'],
    });
    const service = new EvaluationModelService();
    const provider = new DeterministicMockProvider([response(raw, 42)]);
    (service as any).adapter = jest.fn(() => provider);

    const result = await service.optimize('temporary-key', config, '基线 Prompt', []);

    expect(result.output.diagnosis).toBe('约束不清晰');
    expect(result.telemetry).toMatchObject({
      callCount: 1, modelRetryCount: 0, parseRetryCount: 0, parseSucceeded: true,
      responseCharCount: raw.length,
    });
    expect(result.telemetry.responseContentHash).toHaveLength(64);
    expect(JSON.stringify(result.telemetry)).not.toContain('完整候选 Prompt');
  });

  it('tracks a transient model retry before a successful optimizer result', async () => {
    const service = new EvaluationModelService();
    const provider = new DeterministicMockProvider([
      new Error('provider temporarily unavailable 503'),
      response(JSON.stringify({
        diagnosis: '重试成功', proposedPrompt: '候选', changeSummary: '修复',
        riskReasons: [], evidenceCaseIds: [],
      })),
    ]);
    (service as any).adapter = jest.fn(() => provider);

    const result = await service.optimize('temporary-key', config, '基线 Prompt', []);

    expect(result.telemetry).toMatchObject({ callCount: 2, modelRetryCount: 1, parseSucceeded: true });
    expect(result.telemetry.totalLatencyMs).toBeGreaterThanOrEqual(10);
    expect(result.telemetry.attempts.map((item) => item.status)).toEqual(['failed', 'succeeded']);
  });

  it('records a parse retry and a safe structured error without raw response text', async () => {
    const service = new EvaluationModelService();
    const provider = new DeterministicMockProvider([
      response('敏感失败响应全文一'),
      response('敏感失败响应全文二'),
    ]);
    (service as any).adapter = jest.fn(() => provider);

    try {
      await service.optimize('temporary-key', config, '基线 Prompt', []);
      throw new Error('expected optimize to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(OptimizerExecutionError);
      const telemetry = (error as OptimizerExecutionError).telemetry;
      expect(telemetry).toMatchObject({
        callCount: 2,
        parseRetryCount: 1,
        parseSucceeded: false,
        errorCode: 'OPTIMIZER_PARSE_FAILED',
      });
      expect(JSON.stringify(telemetry)).not.toContain('敏感失败响应全文');
      expect(telemetry.responseContentHash).toHaveLength(64);
    }
  });
});

import {
  aggregateModelMetrics,
  buildModelCallMetric,
  estimateModelCost,
  normalizeTokenUsage,
  percentileNearestRank,
} from '../servicecheck-evaluations/usage-metrics';

describe('ServiceCheck normalized usage and estimated cost', () => {
  it('normalizes OpenAI and Anthropic input/output token fields', () => {
    expect(normalizeTokenUsage({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 }))
      .toEqual({ inputTokens: 1000, outputTokens: 200, totalTokens: 1200 });
    expect(normalizeTokenUsage({ input_tokens: 800, output_tokens: 100 }))
      .toEqual({ inputTokens: 800, outputTokens: 100, totalTokens: 900 });
  });

  it('prices input and output separately for a known named model', () => {
    const cost = estimateModelCost('openai', 'gpt-4o-mini', {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      totalTokens: 2_000_000,
    });
    expect(cost).toMatchObject({ status: 'estimated', estimatedUsd: 0.75 });
  });

  it('returns unknown rather than zero for a model absent from the catalog', () => {
    const cost = estimateModelCost('openai', 'unknown-future-model', {
      inputTokens: 100,
      outputTokens: 10,
      totalTokens: 110,
    });
    expect(cost).toMatchObject({ status: 'unknown' });
    expect(cost).not.toHaveProperty('estimatedUsd');
  });

  it('does not show zero cost when a provider omits the input/output split', () => {
    const metric = buildModelCallMetric({
      role: 'optimizer',
      provider: 'openai',
      model: 'gpt-4o-mini',
      rawUsage: { total_tokens: 110 },
    });
    expect(metric.cost).toMatchObject({ status: 'unknown' });
    expect(metric.cost).not.toHaveProperty('estimatedUsd');
  });

  it('calculates nearest-rank P50/P95 and preserves the sample count', () => {
    expect(percentileNearestRank([10, 20, 30, 40], 0.5)).toBe(20);
    expect(percentileNearestRank([10, 20, 30, 40], 0.95)).toBe(40);
    const aggregate = aggregateModelMetrics([
      buildModelCallMetric({ role: 'judge', provider: 'openai', model: 'gpt-4o-mini', rawUsage: { prompt_tokens: 10, completion_tokens: 2 }, latencyMs: 10 }),
      buildModelCallMetric({ role: 'judge', provider: 'openai', model: 'gpt-4o-mini', rawUsage: { prompt_tokens: 20, completion_tokens: 4 }, latencyMs: 20 }),
      buildModelCallMetric({ role: 'judge', provider: 'openai', model: 'gpt-4o-mini', rawUsage: { prompt_tokens: 30, completion_tokens: 6 }, latencyMs: 30 }),
      buildModelCallMetric({ role: 'judge', provider: 'openai', model: 'gpt-4o-mini', rawUsage: { prompt_tokens: 40, completion_tokens: 8 }, latencyMs: 40 }),
    ]);
    expect(aggregate).toMatchObject({
      calls: 4,
      inputTokens: 100,
      outputTokens: 20,
      latency: { sampleCount: 4, totalMs: 100, p50Ms: 20, p95Ms: 40 },
    });
  });
});

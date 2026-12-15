import type { CredentialProvider } from '../temporary-credentials/credential.types';

export type ServiceCheckProvider = CredentialProvider;
export type ModelCallRole = 'persona' | 'customer_service' | 'judge' | 'optimizer';

export const SERVICECHECK_PRICE_CATALOG_VERSION = 'servicecheck-usd-2026-12-08-v1';
export const SERVICECHECK_PRICE_CURRENCY = 'USD';
export const SERVICECHECK_COST_FORMULA =
  '(input_tokens × input_usd_per_million + output_tokens × output_usd_per_million) / 1,000,000';

type PriceEntry = {
  provider: ServiceCheckProvider;
  modelPrefixes: string[];
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  source: string;
};

/**
 * Named, versioned estimates only. Unknown models deliberately stay unknown instead of silently
 * inheriting a nearby model's rate. Rates are standard text-token list prices captured 2026-12-08.
 */
export const SERVICECHECK_PRICE_CATALOG: PriceEntry[] = [
  {
    provider: 'openai',
    modelPrefixes: ['gpt-4o-mini'],
    inputUsdPerMillion: 0.15,
    outputUsdPerMillion: 0.6,
    source: 'https://developers.openai.com/api/docs/models/gpt-4o-mini',
  },
  {
    provider: 'anthropic',
    modelPrefixes: ['claude-sonnet-5'],
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    source: 'https://docs.anthropic.com/en/docs/about-claude/models/migrating-to-claude-4',
  },
  {
    provider: 'anthropic',
    modelPrefixes: ['claude-sonnet-4-6', 'claude-sonnet-4-5'],
    inputUsdPerMillion: 3,
    outputUsdPerMillion: 15,
    source: 'https://docs.anthropic.com/en/docs/about-claude/models/migrating-to-claude-4',
  },
  {
    provider: 'anthropic',
    modelPrefixes: ['claude-haiku-4-5'],
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 5,
    source: 'https://docs.anthropic.com/en/docs/about-claude/models/migrating-to-claude-4',
  },
];

export interface NormalizedTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export type CostEstimate =
  | {
      status: 'estimated';
      currency: typeof SERVICECHECK_PRICE_CURRENCY;
      estimatedUsd: number;
      catalogVersion: typeof SERVICECHECK_PRICE_CATALOG_VERSION;
      formula: typeof SERVICECHECK_COST_FORMULA;
      inputUsdPerMillion: number;
      outputUsdPerMillion: number;
      source: string;
    }
  | {
      status: 'unknown';
      currency: typeof SERVICECHECK_PRICE_CURRENCY;
      catalogVersion: typeof SERVICECHECK_PRICE_CATALOG_VERSION;
      formula: typeof SERVICECHECK_COST_FORMULA;
      reason: string;
    };

export interface ModelCallMetric {
  role: ModelCallRole;
  provider: ServiceCheckProvider;
  model: string;
  usage: NormalizedTokenUsage;
  latencyMs?: number;
  cost: CostEstimate;
}

export interface AggregatedModelMetrics {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  latency: {
    sampleCount: number;
    totalMs: number;
    p50Ms?: number;
    p95Ms?: number;
  };
  cost: CostEstimate;
}

export interface EvaluationUsageMetrics {
  priceCatalogVersion: typeof SERVICECHECK_PRICE_CATALOG_VERSION;
  currency: typeof SERVICECHECK_PRICE_CURRENCY;
  formula: typeof SERVICECHECK_COST_FORMULA;
  calls: ModelCallMetric[];
  roles: {
    persona: AggregatedModelMetrics;
    customerService: AggregatedModelMetrics;
    judge: AggregatedModelMetrics;
  };
  total: AggregatedModelMetrics;
}

export type EvaluationUsageSummary = Omit<EvaluationUsageMetrics, 'calls'>;

export function normalizeTokenUsage(raw: Record<string, unknown> | undefined): NormalizedTokenUsage {
  const source = raw || {};
  const inputTokens = nonNegativeNumber(
    source.input_tokens ?? source.prompt_tokens ?? source.inputTokens ?? source.promptTokens,
  );
  const outputTokens = nonNegativeNumber(
    source.output_tokens ?? source.completion_tokens ?? source.outputTokens ?? source.completionTokens,
  );
  const providedTotal = nonNegativeNumber(source.total_tokens ?? source.totalTokens);
  return {
    inputTokens,
    outputTokens,
    totalTokens: providedTotal || inputTokens + outputTokens,
  };
}

export function buildModelCallMetric(input: {
  role: ModelCallRole;
  provider: ServiceCheckProvider;
  model: string;
  rawUsage?: Record<string, unknown>;
  latencyMs?: number;
}): ModelCallMetric {
  const usage = normalizeTokenUsage(input.rawUsage);
  return {
    role: input.role,
    provider: input.provider,
    model: input.model,
    usage,
    ...(typeof input.latencyMs === 'number' ? { latencyMs: Math.max(0, input.latencyMs) } : {}),
    cost: estimateModelCost(input.provider, input.model, usage),
  };
}

export function estimateModelCost(
  provider: ServiceCheckProvider,
  model: string,
  usage: NormalizedTokenUsage,
): CostEstimate {
  if (usage.totalTokens > 0 && usage.inputTokens + usage.outputTokens === 0) {
    return {
      status: 'unknown',
      currency: SERVICECHECK_PRICE_CURRENCY,
      catalogVersion: SERVICECHECK_PRICE_CATALOG_VERSION,
      formula: SERVICECHECK_COST_FORMULA,
      reason: '供应商仅返回总 Token，缺少 input/output 分项，暂无法估算',
    };
  }
  const price = SERVICECHECK_PRICE_CATALOG.find(
    (entry) => entry.provider === provider && entry.modelPrefixes.some(
      (prefix) => model === prefix || model.startsWith(`${prefix}-`),
    ),
  );
  if (!price) {
    return {
      status: 'unknown',
      currency: SERVICECHECK_PRICE_CURRENCY,
      catalogVersion: SERVICECHECK_PRICE_CATALOG_VERSION,
      formula: SERVICECHECK_COST_FORMULA,
      reason: `价格表中没有 ${provider}/${model}，暂无法估算`,
    };
  }
  const estimatedUsd =
    (usage.inputTokens * price.inputUsdPerMillion +
      usage.outputTokens * price.outputUsdPerMillion) /
    1_000_000;
  return {
    status: 'estimated',
    currency: SERVICECHECK_PRICE_CURRENCY,
    estimatedUsd: roundUsd(estimatedUsd),
    catalogVersion: SERVICECHECK_PRICE_CATALOG_VERSION,
    formula: SERVICECHECK_COST_FORMULA,
    inputUsdPerMillion: price.inputUsdPerMillion,
    outputUsdPerMillion: price.outputUsdPerMillion,
    source: price.source,
  };
}

export function aggregateModelMetrics(calls: ModelCallMetric[]): AggregatedModelMetrics {
  const latencies = calls
    .map((call) => call.latencyMs)
    .filter((value): value is number => typeof value === 'number')
    .sort((left, right) => left - right);
  const knownCosts = calls.filter(
    (call): call is ModelCallMetric & { cost: Extract<CostEstimate, { status: 'estimated' }> } =>
      call.cost.status === 'estimated',
  );
  const unknown = calls.find((call) => call.cost.status === 'unknown');
  const cost: CostEstimate = unknown
    ? {
        status: 'unknown',
        currency: SERVICECHECK_PRICE_CURRENCY,
        catalogVersion: SERVICECHECK_PRICE_CATALOG_VERSION,
        formula: SERVICECHECK_COST_FORMULA,
        reason: unknown.cost.status === 'unknown' ? unknown.cost.reason : '部分调用暂无法估算',
      }
    : {
        status: 'estimated',
        currency: SERVICECHECK_PRICE_CURRENCY,
        estimatedUsd: roundUsd(knownCosts.reduce((sum, call) => sum + call.cost.estimatedUsd, 0)),
        catalogVersion: SERVICECHECK_PRICE_CATALOG_VERSION,
        formula: SERVICECHECK_COST_FORMULA,
        inputUsdPerMillion: knownCosts[0]?.cost.inputUsdPerMillion ?? 0,
        outputUsdPerMillion: knownCosts[0]?.cost.outputUsdPerMillion ?? 0,
        source: knownCosts.length === 1
          ? knownCosts[0].cost.source
          : 'sum of named model rates in catalog',
      };
  return {
    calls: calls.length,
    inputTokens: calls.reduce((sum, call) => sum + call.usage.inputTokens, 0),
    outputTokens: calls.reduce((sum, call) => sum + call.usage.outputTokens, 0),
    totalTokens: calls.reduce((sum, call) => sum + call.usage.totalTokens, 0),
    latency: {
      sampleCount: latencies.length,
      totalMs: latencies.reduce((sum, value) => sum + value, 0),
      ...(latencies.length ? {
        p50Ms: percentileNearestRank(latencies, 0.5),
        p95Ms: percentileNearestRank(latencies, 0.95),
      } : {}),
    },
    cost,
  };
}

export function buildEvaluationUsageMetrics(calls: ModelCallMetric[]): EvaluationUsageMetrics {
  return {
    priceCatalogVersion: SERVICECHECK_PRICE_CATALOG_VERSION,
    currency: SERVICECHECK_PRICE_CURRENCY,
    formula: SERVICECHECK_COST_FORMULA,
    calls,
    roles: {
      persona: aggregateModelMetrics(calls.filter((call) => call.role === 'persona')),
      customerService: aggregateModelMetrics(
        calls.filter((call) => call.role === 'customer_service'),
      ),
      judge: aggregateModelMetrics(calls.filter((call) => call.role === 'judge')),
    },
    total: aggregateModelMetrics(calls),
  };
}

export function buildEvaluationUsageSummary(calls: ModelCallMetric[]): EvaluationUsageSummary {
  const { calls: _calls, ...summary } = buildEvaluationUsageMetrics(calls);
  return summary;
}

export function percentileNearestRank(sortedValues: number[], percentile: number): number | undefined {
  if (!sortedValues.length) return undefined;
  const rank = Math.max(1, Math.ceil(percentile * sortedValues.length));
  return sortedValues[Math.min(sortedValues.length - 1, rank - 1)];
}

function nonNegativeNumber(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0;
}

function roundUsd(value: number): number {
  return Number(value.toFixed(8));
}

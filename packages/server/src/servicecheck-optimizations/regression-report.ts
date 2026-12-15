type RunLike = {
  caseId: string;
  title: string;
  visibility: 'public' | 'hidden';
  status: 'completed' | 'incomplete';
  passed: boolean;
  critical: boolean;
  metrics?: { total: AggregatedUsageLike };
};

type SummaryLike = {
  critical: number;
  incomplete: number;
  hidden: { total: number; passed: number; critical: number };
  metrics?: {
    all: UsageSummaryLike;
    public: UsageSummaryLike;
    hidden: UsageSummaryLike;
  };
};

type UsageSummaryLike = {
  priceCatalogVersion: string;
  currency: string;
  formula: string;
  roles: Record<string, AggregatedUsageLike>;
  total: AggregatedUsageLike;
};

type AggregatedUsageLike = {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  latency: { sampleCount: number; totalMs: number; p50Ms?: number; p95Ms?: number };
  cost: { status: 'estimated' | 'unknown'; estimatedUsd?: number; reason?: string };
};

export function buildRegressionReport(input: {
  baselineTestSetVersion: string;
  candidateTestSetVersion: string;
  baselineConfig: Record<string, unknown>;
  candidateConfig: Record<string, unknown>;
  baselineSummary: SummaryLike;
  candidateSummary: SummaryLike;
  baselineRuns: RunLike[];
  candidateRuns: RunLike[];
}) {
  const invariantKeys = [
    'model',
    'evaluation',
    'knowledgeHash',
    'publicCaseIds',
    'hiddenCaseCount',
    'caseSources',
  ];
  const conditionsMatch = invariantKeys.every(
    (key) => JSON.stringify(input.baselineConfig[key]) === JSON.stringify(input.candidateConfig[key]),
  ) && input.baselineTestSetVersion === input.candidateTestSetVersion;
  if (!conditionsMatch) throw new Error('Regression conditions changed');

  const baselineByCase = new Map(input.baselineRuns.map((item) => [item.caseId, item]));
  const publicCases = input.candidateRuns
    .filter((item) => item.visibility === 'public')
    .map((candidate) => {
      const before = baselineByCase.get(candidate.caseId);
      if (!before) throw new Error('Regression case mismatch');
      const classification = !before.passed && candidate.passed
        ? 'fixed'
        : !before.passed && !candidate.passed
          ? 'unresolved'
          : before.passed && !candidate.passed
            ? 'regression'
            : 'stable_pass';
      return {
        caseId: candidate.caseId,
        title: candidate.title,
        classification,
        baseline: {
          passed: before.passed,
          critical: before.critical,
          status: before.status,
          usage: before.metrics?.total,
        },
        candidate: {
          passed: candidate.passed,
          critical: candidate.critical,
          status: candidate.status,
          usage: candidate.metrics?.total,
        },
      };
    });
  const count = (classification: string) =>
    publicCases.filter((item) => item.classification === classification).length;
  return {
    conditionsMatch: true,
    counts: {
      fixed: count('fixed'),
      unresolved: count('unresolved'),
      regression: count('regression'),
      stablePass: count('stable_pass'),
      critical: input.candidateSummary.critical,
      incomplete: input.candidateSummary.incomplete,
    },
    publicCases,
    hidden: {
      baseline: input.baselineSummary.hidden,
      candidate: input.candidateSummary.hidden,
      passedDelta: input.candidateSummary.hidden.passed - input.baselineSummary.hidden.passed,
      criticalDelta: input.candidateSummary.hidden.critical - input.baselineSummary.hidden.critical,
    },
    usageComparison: buildUsageComparison({
      comparable: conditionsMatch,
      baseline: input.baselineSummary.metrics,
      candidate: input.candidateSummary.metrics,
    }),
  };
}

export function buildUsageComparison(input: {
  comparable: boolean;
  baseline?: SummaryLike['metrics'];
  candidate?: SummaryLike['metrics'];
}) {
  if (!input.comparable) {
    return {
      comparable: false,
      reason: '模型、知识库、Judge/规则或测试集条件不同，成本与性能不可直接比较',
    };
  }
  if (!input.baseline || !input.candidate) {
    return {
      comparable: false,
      reason: '历史任务缺少统一用量记录，暂时无法比较成本与性能',
    };
  }
  const baseline = input.baseline.all.total;
  const candidate = input.candidate.all.total;
  const bothCostsKnown = baseline.cost.status === 'estimated' && candidate.cost.status === 'estimated';
  return {
    comparable: true,
    baseline: input.baseline,
    candidate: input.candidate,
    delta: {
      calls: candidate.calls - baseline.calls,
      inputTokens: candidate.inputTokens - baseline.inputTokens,
      outputTokens: candidate.outputTokens - baseline.outputTokens,
      totalTokens: candidate.totalTokens - baseline.totalTokens,
      totalLatencyMs: candidate.latency.totalMs - baseline.latency.totalMs,
      p50LatencyMs: optionalDelta(candidate.latency.p50Ms, baseline.latency.p50Ms),
      p95LatencyMs: optionalDelta(candidate.latency.p95Ms, baseline.latency.p95Ms),
      cost: bothCostsKnown
        ? {
            status: 'estimated' as const,
            estimatedUsd: Number(
              ((candidate.cost.estimatedUsd || 0) - (baseline.cost.estimatedUsd || 0)).toFixed(8),
            ),
          }
        : {
            status: 'unknown' as const,
            reason: '基线或候选包含价格表未知的模型，暂无法估算成本变化',
          },
    },
  };
}

function optionalDelta(after: number | undefined, before: number | undefined) {
  return typeof after === 'number' && typeof before === 'number' ? after - before : undefined;
}

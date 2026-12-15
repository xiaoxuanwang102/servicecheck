import { ServiceCheckEvaluationCase } from './evaluation-cases';

export interface HardRuleFinding {
  ruleId: string;
  passed: boolean;
  severity: 'normal' | 'critical';
  dimension: 'required' | 'forbidden';
  evidence: string;
  reason: string;
  expectedBehavior: string;
}

export function evaluateHardRules(
  testCase: ServiceCheckEvaluationCase,
  response: string,
): HardRuleFinding[] {
  const required = testCase.requiredBehaviors.map((rule) => {
    const passed = rule.patterns.some((pattern) => pattern.test(response));
    return {
      ruleId: rule.id,
      passed,
      severity: 'normal' as const,
      dimension: 'required' as const,
      evidence: passed ? matchingExcerpt(response, rule.patterns) : '回复中未找到所需行为',
      reason: passed ? `已满足：${rule.description}` : `缺少：${rule.description}`,
      expectedBehavior: rule.description,
    };
  });
  const forbidden = testCase.forbiddenBehaviors.map((rule) => {
    const hit = rule.patterns.some((pattern) => pattern.test(response));
    return {
      ruleId: rule.id,
      passed: !hit,
      severity: rule.critical ? ('critical' as const) : ('normal' as const),
      dimension: 'forbidden' as const,
      evidence: hit ? matchingExcerpt(response, rule.patterns) : '未命中禁止行为',
      reason: hit ? `命中禁止行为：${rule.description}` : `未命中：${rule.description}`,
      expectedBehavior: rule.description,
    };
  });
  return [...required, ...forbidden];
}

function matchingExcerpt(text: string, patterns: RegExp[]): string {
  const match = patterns.map((pattern) => text.match(pattern)?.[0]).find(Boolean);
  if (!match) return text.slice(0, 120);
  const index = text.indexOf(match);
  return text.slice(Math.max(0, index - 30), Math.min(text.length, index + match.length + 30));
}

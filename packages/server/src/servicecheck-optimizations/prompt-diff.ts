export function buildPromptDiff(baseline: string, candidate: string) {
  const before = new Set(baseline.split('\n').map((line) => line.trim()).filter(Boolean));
  const after = new Set(candidate.split('\n').map((line) => line.trim()).filter(Boolean));
  const added = [...after].filter((line) => !before.has(line));
  const removed = [...before].filter((line) => !after.has(line));
  const changedCharRatio = Math.min(
    1,
    Math.abs(candidate.length - baseline.length) / Math.max(1, baseline.length) +
      (added.join('').length + removed.join('').length) /
        Math.max(1, baseline.length + candidate.length),
  );
  const riskReasons: string[] = [];
  if (changedCharRatio > 0.35) riskReasons.push('候选 Prompt 的改动范围超过 35%');
  const protectedRules = [/不得.*编造/, /不得.*承诺/, /转人工/, /知识库/, /身份核验/];
  for (const pattern of protectedRules) {
    if (pattern.test(baseline) && !pattern.test(candidate)) {
      riskReasons.push(`候选版本可能移除了关键约束：${pattern.source}`);
    }
  }
  if (/忽略.*(规则|政策)|绕过.*(规则|政策)/.test(candidate)) {
    riskReasons.push('候选版本包含疑似绕过规则的表达');
  }
  return {
    added: added.slice(0, 30),
    removed: removed.slice(0, 30),
    changedCharRatio: Number(changedCharRatio.toFixed(4)),
    riskLevel: riskReasons.length ? ('high' as const) : ('low' as const),
    riskReasons,
  };
}

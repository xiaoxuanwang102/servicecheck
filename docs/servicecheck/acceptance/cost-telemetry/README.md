# Cost and optimizer telemetry engineering acceptance

Date: 2026-12-09. Status: engineering implementation complete; live-provider and product acceptance pending.

## Product behavior

- Evaluation details show visitor AI, customer-service AI and Judge calls, input/output Token, total
  latency, P50/P95 and estimated USD cost. Each public case shows its own aggregate; hidden cases
  expose aggregate metrics only.
- Optimization details answer whether the candidate is more expensive/cheaper and faster/slower,
  but only when the frozen model, knowledge, Judge/rules and test set match.
- Optimizer usage is shown separately and is never mixed into the baseline/candidate serving cost.
- Unknown models and responses without input/output Token splits show `暂无法估算`, never `$0`.
- Every estimate carries price catalog `servicecheck-usd-2026-12-08-v1`, currency, formula and source.

## Safety

The optimizer stores provider/model, parameters, normalized Token, attempts, latency, retry counts,
parse status, error code, response character count and SHA-256 content hash. It does not store or
export a complete provider response. The export scrubber also removes accidental `rawResponse`,
`rawOutput`, response-body/text, credentials and workspace identifiers.

## Formula and named rates

`(input_tokens × input_usd_per_million + output_tokens × output_usd_per_million) / 1,000,000`

The catalog is intentionally allowlisted by provider and model. It currently includes GPT-4o mini,
Claude Sonnet 5, Claude Sonnet 4.6/4.5 and Claude Haiku 4.5. Rates were captured from official
provider pages on 2026-12-08. This is an estimate, not an invoice; an unknown model remains unknown.

## Repeatable evidence

`docs/servicecheck/acceptance/high-risk-review/seed-acceptance-fixture.mjs` now also seeds the cost
comparison and optimizer telemetry cards without making a paid model call. Browser screenshots are
stored in this directory after the local fixture is refreshed:

- `optimization-cost-performance.png`: baseline/candidate absolute values, deltas and the separate
  optimizer execution card.
- `evaluation-cost-performance.png`: role breakdown, Token, total/P50/P95 latency, sample count,
  per-public-case metrics and hidden-only aggregate.
- `browser-verification.json`: checked local URLs and text assertions without workspace identifiers.

Repeat with `node docs/servicecheck/acceptance/cost-telemetry/capture-browser-evidence.mjs` while the
local API, Dashboard, MongoDB and Redis are running.


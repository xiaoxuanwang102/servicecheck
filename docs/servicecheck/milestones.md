# ServiceCheck engineering milestones

## Stage 0 — baseline audit

Acceptance checks:

- Read PRD v1.1 and the local-run notes.
- Preserve the local MongoDB launcher, system-font change, pnpm build-script allowlist, and the
  existing workshop-room feature.
- Record that this source copy has no `.git` metadata, so change review must use an explicit file
  list rather than `git diff`.
- Run server tests/build and dashboard build after each vertical slice.

## Stage 1 — anonymous workspace foundation

Acceptance checks:

- `GET /api/v1/workspace` creates a cryptographically random anonymous session when needed.
- Production uses the signed HttpOnly `__Host-servicecheck_session` cookie with Secure,
  SameSite=Lax, and Path=/; development uses an unprefixed non-Secure cookie for local HTTP.
- MongoDB stores only SHA-256 token hashes and expires sessions/workspaces after 30 days.
- Invalid or absent sessions cannot access protected API routes in ServiceCheck mode.
- Unmigrated legacy routes fail closed in ServiceCheck mode instead of exposing shared collections.
- Dashboard initializes the workspace before parallel page queries begin.
- Workspace-owned repositories use the `inWorkspace()` filter helper; legacy collections are not
  considered migrated until every read/write path adopts it and passes cross-workspace tests.

## Stage 2 — temporary model credentials

Status: completed on 2026-12-04.

- Validate only allowlisted providers, encrypt keys with AES-256-GCM, and store the envelope in
  Redis for two hours.
- Expose only configured state, last four characters, and remaining TTL.
- Queue jobs contain workspace ID and provider only; workers resolve the key at execution time.
- ServiceCheck Settings fixes the API host, removes arbitrary provider URLs, and clears plaintext
  form state immediately after each test attempt.

## Stage 3 — projects and immutable versions

Status: engineering validation completed on 2026-12-04; awaiting product acceptance.

- Workspace-isolated projects, knowledge-base snapshots, and append-only Prompt versions.
- Seed one Chinese ecommerce after-sales example project per new workspace.
- Reject mutation of a version already referenced by an experiment.
- Product path verified locally: first-load example, project creation, Prompt v1 → v2 lineage, and
  an explicit 20,000/20,002-character knowledge-injection truncation warning.
- Contract tests cover malformed/unauthorized IDs, cross-workspace access and parent references,
  immutable snapshots, finite knowledge injection, and idempotent example seeding.

## Stage 4 — baseline evaluation

Status: engineering implementation completed on 2026-12-04; live provider acceptance pending.

- Freeze Prompt, knowledge, model/Judge/rule versions, and the versioned test-set identity.
- Queue only opaque workspace/experiment/provider identifiers; resolve temporary keys in the Worker.
- Run required/forbidden/Critical hard rules and one fixed Judge for three public and two hidden
  cases; Judge failures remain incomplete instead of defaulting to pass.
- Show public transcripts and evidence, while exposing only hidden pass/Critical aggregates.
- Without a configured provider key, return a Chinese 412 precondition and link the product to
  Settings. A live paid-model run remains a user-performed acceptance action.

## Stage 5 — one-candidate optimization and regression

- One-candidate optimizer with structured decision trajectory and deterministic risk routing.
- Fixed-case gate, public/hidden regression, comparison report, and explicit human decision.
- Bull payloads contain identifiers and provider only; both optimizer and evaluator resolve the
  temporary credential inside their workers.
- Candidate regression refuses changed experimental conditions and reports Fixed, Unresolved,
  Regression, Stable Pass, Critical, incomplete cases, and hidden-set deltas.
- Candidate adoption is never automatic: accept/reject updates Prompt status and the project pointer
  only after an explicit user action.

Status: engineering implementation completed on 2026-12-04; live provider acceptance pending.

## Stage 6+ — public deployment hardening

- Persistent production MongoDB/Redis, HTTPS same-origin deployment, rate limits and daily quotas.
- Workspace data export and cascade deletion after 30 days of inactivity.
- Reviewed Hugging Face wording importer and expanded multi-turn ecommerce case library.

### Stage 6B — task centers, export and public-demo governance

Status: engineering implementation completed on 2026-12-07; product acceptance pending.

- Added conversation, evaluation and optimization task centers backed by actual project/task state.
- Added workspace-safe JSON/JSONL optimization trace downloads with public transcripts and hidden
  aggregates only.
- Added Redis-backed IP/workspace limits, workspace creation and daily task quotas, cross-task
  workspace locking, global concurrency slots and expiring crash-recovery leases.
- Added project/version/case/turn quotas and 30-day cascade plus orphan cleanup across MongoDB and
  Redis.
- Full server result: 16 suites / 135 tests; PDF integration: 1 suite / 2 tests. Server, SDK and
  Dashboard production builds pass.

### Stage 6A — multi-turn evaluation engine

Status: engineering implementation completed on 2026-12-05; live provider acceptance pending.

- Upgrade the repository-owned set to `cn-ecommerce-multiturn-v2` with visitor goals, Persona
  traits, known information, server-gated hidden information, and a four-turn cap per current case.
- Carry complete dialogue history for visitor and customer-service turns; evaluate hard rules and
  the fixed Judge against the full dialogue.
- Persist per-turn model/latency/usage and explicit goal, handoff, Critical, repeat, max-turn,
  timeout, credential, provider, and Judge-parse termination paths.
- Deterministic mock-provider tests cover successful dynamic disclosure, timeout, provider error,
  malformed Judge output, and expired API Key without needing a paid credential.

### Stage 6C — high-risk pre-review and recoverable manual regression

Status: engineering implementation completed on 2026-12-08; product acceptance pending.

- High-risk Prompt Diff stops in `waiting_pre_review`; no evaluation document or queue job is
  created before an explicit human action.
- Regression lifecycle distinguishes waiting to run, running, recoverable failure, waiting for a
  final decision, accepted and rejected.
- Human edits create immutable child Prompt versions with parent and source optimization-task
  lineage. Agent candidates and prior regression rounds remain available for audit.
- Redis task reservation makes repeated or concurrent confirmation idempotent at the execution
  boundary. Failed regression remains editable and can create a later round.
- Full server result: 16 suites / 140 tests; PDF integration: 1 suite / 2 tests. Server, SDK and
  Dashboard production builds pass.
- Repeatable fixture, state evidence and desktop screenshots are stored under
  `docs/servicecheck/acceptance/high-risk-review/`.

### Stage 6D — two-stage target gate and full regression

Status: engineering implementation completed on 2026-12-08; product acceptance pending.

- Each candidate round first evaluates only the selected public baseline failures. Hidden cases are
  never run or exposed during this target gate.
- A failed target gate records pass/Critical/incomplete counts, enters a recoverable state and does
  not create a full-suite evaluation.
- A passed gate creates a child full-regression evaluation with the same frozen Prompt, model,
  knowledge, Judge, hard-rule and test-set versions, then runs the complete public and hidden set.
- Task history and JSON/JSONL export retain both gate and full-evaluation identifiers while still
  excluding hidden raw cases and workspace identifiers.
- Full server result: 16 suites / 144 tests; PDF integration: 1 suite / 2 tests. Server, SDK and
  Dashboard production builds pass.
- Desktop evidence is stored under `docs/servicecheck/acceptance/two-stage-regression/`.

### Stage 6E — broader traceable Chinese ecommerce test set

Status: engineering implementation completed on 2026-12-09; live-provider acceptance pending.

- Upgraded real evaluations to `cn-ecommerce-multiturn-v3`: 7 public and 5 hidden cases, with
  return, exchange, logistics and price-protection coverage.
- Kept repository-owned policy and rules as the only truth. Hugging Face datasets contribute only
  intent/expression seeds; source URL, accessed revision, license and transformation notes are stored.
- Each real baseline freezes the case-source metadata, and both target gate and full regression
  inherit it with the rest of the experimental configuration.
- The old no-key demo stays truthfully labelled as the smaller v2 fixture rather than being
  represented as a v3 evaluation.
- Acceptance evidence is stored under `docs/servicecheck/acceptance/test-set-v3/`.

### Stage 6F — normalized cost and optimizer telemetry

Status: engineering implementation completed on 2026-12-09; live-provider acceptance pending.

- Added a provider/model allowlisted USD price catalog with an explicit snapshot version and formula.
  Unknown models or missing input/output splits stay unknown rather than appearing as zero cost.
- Stored per-call normalized Token, latency and estimate; evaluation summaries expose visitor,
  customer-service and Judge roles plus total/P50/P95 and hidden-only aggregates.
- Added condition-gated baseline/candidate deltas and per-public-case usage to regression reports.
- Added optimizer model, parameters, attempts, Token, total latency, model/parse retries, parse status,
  error code, response length and hash. Full provider response text is never persisted or exported.
- Evaluation and optimization details now present the metrics in product-language cards.
- Acceptance evidence is stored under `docs/servicecheck/acceptance/cost-telemetry/`.

### Stage 6G — named OpenAI-compatible providers

Status: engineering implementation completed on 2026-12-10; live-provider acceptance pending.

- Added DeepSeek and separate Alibaba Cloud Model Studio/Qwen China-mainland and international
  provider profiles while retaining OpenAI and Anthropic.
- Every named provider has a fixed official HTTPS endpoint, independent encrypted Redis credential
  slot and model allowlist. Custom Base URL, endpoint and host fields are rejected server-side.
- New projects freeze provider, endpoint profile and model into the immutable Prompt snapshot.
  Existing baselines and regressions continue to use their frozen configuration.
- DeepSeek uses the current official `deepseek-flash` and `deepseek-v4-pro` model names and omits
  unsupported temperature parameters. Qwen MVP uses `qwen-plus` for each explicit region.
- Full ServiceCheck Server result: 17 suites / 164 tests; PDF integration: 1 suite / 2 tests.
  Scenarios core: 23 suites / 391 tests (legacy live-dataset integration skipped without its
  separate legacy server). Scenarios core, Server, SDK and Dashboard production builds pass.
- Acceptance evidence is stored under `docs/servicecheck/acceptance/named-providers/`.

### Stage 7A — platform-neutral public deployment package

Status: engineering implementation completed on 2026-12-14; Docker/HTTPS runtime acceptance blocked.

- Added a single-host Compose topology with Caddy as the only public service. Dashboard and API
  share one HTTPS origin; MongoDB, Redis, Next.js and NestJS publish no host ports.
- MongoDB uses a persistent volume. Redis is intentionally ephemeral, so temporary model keys and
  in-flight queue state are not backed up and users reconfigure Key after a restart.
- Added real Mongo/Redis readiness, bounded dependency probes and transient Redis error handling.
  Local fault injection proved live=200, ready=503 while Redis was down and automatic ready=200
  after Redis recovered without restarting the API.
- Added production secret-strength validation, non-root application images, pinned versions,
  security headers, forwarding-header overwrite, body limits and log rotation.
- Added Mongo backup/restore, public smoke, static verification, deployment/rollback instructions
  and CI test/build/Compose/image-build steps.
- Added a production cookie regression test for the `__Host-` name, HttpOnly, Secure, SameSite=Lax,
  Path=/ and absence of Domain. Final Server result is 18 suites / 173 tests plus PDF integration
  2/2; scenarios-core is 23 suites / 391 tests. Scenarios-core, Server, SDK and Dashboard production
  builds pass.
- Local browser evidence confirms the portfolio-demo, sensitive-data and two-hour temporary-Key
  notices. It is not treated as proof of public HTTPS.
- Runtime evidence is incomplete because this development machine has no Docker command and no
  public host/domain authority. Acceptance details are under
  `docs/servicecheck/acceptance/public-deployment/`.

### Stage 8A — local ecommerce dataset iteration v4

Status: engineering implementation completed on 2026-12-14; optional live-provider sampling pending.

- Upgraded real evaluations to `cn-ecommerce-multiturn-v4`: 12 public and 8 hidden reviewed cases.
- Added immediate handoff, coupon authority, logistics threshold, bank-refund timing, opened
  intimate-product and proactive OTP-disclosure boundaries.
- Added three reviewed synthetic Hugging Face sources as expression/structure seeds and recorded four
  rejected sources whose licensing was missing, contradictory or not yet reviewed.
- Added four project-authored Markdown knowledge bases and 20 fully synthetic Chinese ecommerce
  conversations under `examples/servicecheck-experience/` for local product use.
- The first deterministic run found and fixed a false positive where “不能保证今天到账” matched a
  broad guarantee rule. The final six safe fixtures pass and all six unsafe fixtures raise Critical.
- Final Server result: 18 suites / 174 tests; PDF integration: 1 suite / 2 tests. Server build and the
  v4 acceptance verifier pass. Evidence is under `docs/servicecheck/acceptance/test-set-v4/`.


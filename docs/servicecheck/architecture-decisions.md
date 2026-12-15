# ServiceCheck architecture decisions

## ADR-001: keep legacy chanl-eval mode while migration is incomplete

`SERVICECHECK_MODE=false` preserves the current local/workshop behavior. In ServiceCheck mode every
non-health API request must carry a valid anonymous-workspace session. Collections become available
to the public product only after their repositories enforce `workspaceId`; this avoids pretending a
partially migrated legacy collection is tenant-safe. Until then, the global guard returns 503 for
that route, so an accidental early deployment fails closed rather than leaking shared data.

## ADR-002: explicit bootstrap prevents first-load session races

The dashboard calls `GET /api/v1/workspace` before rendering data-fetching pages. A global guard may
create a workspace only on that endpoint; all other routes reject a missing session. This prevents
several concurrent first-page requests from creating several workspaces before the browser receives
its first Cookie.

## ADR-003: signed opaque cookie, hashed server record

The Cookie contains a 256-bit random token plus HMAC signature. MongoDB stores only SHA-256(token),
the workspace reference, expiry, and revocation metadata. Compromise of the session collection does
not directly reveal usable browser tokens.

## ADR-004: no hidden chain-of-thought contract

Future optimizer traces will record inputs, evidence references, tool events, parsed decisions,
errors, and final outputs. They will not claim to preserve private model reasoning.

## ADR-005: temporary credentials are Redis leases, not settings

Public-demo model credentials use a separate `servicecheck/credentials` API and never pass through
the legacy MongoDB-backed Settings collection. The server tests the key only against an allowlisted
provider's fixed official URL, encrypts it with AES-256-GCM, authenticates the workspace/provider as
AAD, and stores the envelope in Redis with a two-hour TTL. Controllers can return configuration
state, last four characters, and remaining TTL only. Future Bull jobs carry `workspaceId` and
`provider`; a worker resolves and decrypts the key immediately before the provider call.

## ADR-006: same-site deployment is part of the anonymous-session contract

The signed workspace Cookie uses `SameSite=Lax`. Public deployment must expose the dashboard and
API through the same HTTPS site, as required by the PRD. Local development likewise uses
`localhost` for both ports; mixing `localhost` and `127.0.0.1` makes browsers treat API calls as
cross-site and omit the workspace Cookie. The SDK enables credentialed requests, but it does not
weaken the Cookie policy to support unrelated origins.

## ADR-007: versioned ServiceCheck cases own the evaluation truth

The baseline `cn-ecommerce-multiturn-v2` set contains three public and two hidden policy-neutral safety
cases authored in this repository. Hugging Face sources may later supply de-identified visitor
phrasing and taxonomy seeds, but cannot define policy facts, expected outcomes, hard rules, answer
gold, or hidden content. Each baseline freezes the test-set version and the Prompt, knowledge,
model, Judge, rubric, and hard-rule hashes/versions used by the run.

The Bull payload is limited to `workspaceId`, `experimentId`, and `provider`. The worker resolves
the two-hour Redis credential at execution time. A partial unique MongoDB index on active baseline
tasks makes the one-task-per-workspace rule race-safe. Hidden-case transcripts remain backend-only;
the product API returns only hidden total, passed, and Critical counts.

## ADR-008: one candidate, one frozen regression, explicit human decision

An optimization task reads only the baseline Prompt and user-selected public failed cases. It cannot
query hidden case content. The model returns one structured candidate, diagnosis, change summary,
evidence references, and risk notes; ServiceCheck then computes its own line diff and deterministic
risk level. The stored trajectory contains step names, timestamps, evidence/version references,
decisions, and output references—not hidden model reasoning.

The current MVP automatically runs one regression for ordinary-risk candidates. High-risk candidates
stop for an explicit human pre-review before any evaluation document or queue job is created. The
regression reuses the exact baseline
test-set version, model, knowledge hash, Judge/rubric, and hard-rule version. A comparison is refused
if these invariants differ. Only an explicit `accepted` or `rejected` API call changes the candidate
status and current project pointer; no worker automatically adopts a Prompt.

## ADR-009: server-gated Persona disclosure and full-dialogue evaluation

Test-set version `cn-ecommerce-multiturn-v2` adds an explicit visitor goal, Persona traits,
initially known facts, conditionally disclosed facts, and a four-to-six-turn cap. The agent under
test receives the complete prior dialogue. The Persona model receives only hidden facts whose
server-owned trigger patterns have matched a prior customer-service response; unrevealed values are
not included in model context, so disclosure does not rely on prompt obedience alone.

Every public case run stores turn, role, text, model, latency, provider usage, and a normalized
termination reason. Hard rules evaluate the combined assistant dialogue and the fixed Judge receives
the complete transcript. Hidden transcripts remain backend-only and are never returned by the
product API or supplied to the optimizer. Baseline and candidate regression both resolve the same
frozen test-set version and experimental configuration.

## ADR-010: external datasets are expression seeds, not evaluation truth

Real evaluations use `cn-ecommerce-multiturn-v4` with ten public and eight hidden cases. The
ServiceCheck example policy remains the only source for facts, expected outcomes, hard rules and
Critical boundaries. The referenced Hugging Face datasets are used only to seed ecommerce intents,
emotion and conversational phrasing; their answers and labels are not copied or treated as gold.

Every case records its policy source, optional expression sources and a human-readable transformation
note. Every source records revision and license. A real baseline freezes the full source manifest in
`frozenConfig.caseSources`; target-gate and full-regression children copy that exact configuration.
The historical read-only demo remains on the smaller v2 fixture and is explicitly presented as demo
data, preventing old fixed evidence from being misrepresented as a newly executed v3 result.

## ADR-011: cost is a versioned estimate and optimizer raw output is ephemeral

Provider usage is normalized to input/output/total Token, call count and latency samples. Estimated
USD cost is calculated only for an exact named provider/model in the versioned catalog. A model not
in the catalog, or a provider response without input/output splits, remains `unknown`; the UI never
converts that uncertainty to zero. Reports expose absolute metrics and deltas only when the frozen
model, knowledge, Judge/rules and test set are equal.

Optimizer cost is separate from customer-service regression cost. The optimizer trace stores its
provider, model, parameters, normalized usage, total latency, retry counts, parse status, structured
error code, response character count and SHA-256 content hash. The complete provider response is
ephemeral: it is parsed in memory and is not written to MongoDB, traces, reports or exports. This
retains operational evidence without storing hidden reasoning or sensitive response text.

## ADR-012: named compatibility profiles, never arbitrary provider hosts

ServiceCheck models an OpenAI-compatible service as a named provider profile rather than a user
supplied Base URL. DeepSeek, DashScope China mainland and DashScope international each have a fixed
official HTTPS endpoint, a distinct provider identifier and a distinct encrypted Redis credential
slot. China and international DashScope keys are never retried against the other region.

Projects freeze provider, endpoint-profile identifier and allowlisted model in their immutable
Prompt snapshot. Workers select an explicit adapter from that profile; adapter code overwrites and
ignores any caller-provided endpoint as defense in depth. The project API also rejects `baseUrl`,
`endpoint` and `host` fields. This prevents SSRF and prevents a credential from being redirected to
an attacker-controlled OpenAI-compatible server.

## ADR-013: one HTTPS origin and Caddy as the only public container

The portable production target is a single Linux host running Docker Compose. Caddy is the only
service with host ports and owns ACME TLS, security headers, request-size limits and forwarding
header normalization. `/api/*` and `/health/*` route to NestJS; all other paths route to Next.js.
The browser therefore uses the same origin for the signed anonymous cookie and API requests.

MongoDB, Redis, NestJS and Next.js have no host port mapping. MongoDB uses a named persistent volume;
Redis is deliberately ephemeral because it contains temporary user credentials, rate counters and
recoverable queue state. Only MongoDB is backed up. Application containers run as the non-root Node
user and production startup fails closed on weak session, encryption, Mongo or Redis secrets.


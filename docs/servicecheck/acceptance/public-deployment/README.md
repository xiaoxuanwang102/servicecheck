# Public deployment acceptance

Status on 2026-12-14: deployment package engineering completed; Docker/HTTPS runtime acceptance
blocked because the development machine does not have the `docker` command and no public host or
domain has been authorized.

## Verified locally

- `/health/live` returns 200 while dependencies are healthy.
- `/health/ready` performs real MongoDB and Redis pings and returns 200 when both are healthy.
- Stopping Redis no longer terminates Node. `live` remained 200 while `ready` returned 503 with a
  Chinese recovery message within the bounded probe timeout.
- Restarting Redis restored `ready` to 200 without restarting the API.
- Production environment validation accepts strong secrets and rejects weak session, encryption,
  MongoDB and Redis secrets.
- The production anonymous-session test verifies the `__Host-` cookie has HttpOnly, Secure,
  SameSite=Lax and Path=/, and no Domain attribute.
- `compose.yml` and the CI workflow parse as YAML. Shell scripts pass `bash -n`.
- Static deployment verification confirms only Caddy publishes ports, MongoDB has a persistent
  volume, Redis is intentionally ephemeral, images are version-pinned, application containers are
  non-root, forwarding headers are overwritten, TLS/security headers and log rotation are present.
- The local browser acceptance verifies the portfolio-demo warning, no-Key example entry, two-hour
  temporary-Key notice, sensitive-data warning and restart recovery copy. It intentionally records
  `productionHttpsRuntimeVerified=false` because this is local HTTP evidence, not public TLS proof.
- Final local regression: Server 18 suites / 173 tests plus PDF integration 2/2; scenarios-core
  23 suites / 391 tests. Its legacy live-dataset suite now probes the actual export capability and
  explicitly skips when the separate legacy API is unavailable, instead of mistaking an unrelated
  healthy service for that API. Scenarios core, Server, SDK and Dashboard production builds pass.

## Not yet verified

- `docker compose config` using the real Compose implementation.
- Server/Dashboard image builds from the pinned base image.
- Cold start, container restart and Mongo volume persistence.
- Real Caddy ACME issuance and same-origin HTTPS routing.
- Mongo backup → destructive test restore → API readability drill.
- Production smoke, forged-XFF rate-limit test, resource baseline and peak measurement.

These checks must run on the target Linux host before the product can be called publicly delivered.
The permanent public URL remains blocked on user-provided host/domain/DNS authority.

Artifacts:

- `deploy/servicecheck/compose.yml` and `Caddyfile`
- `.env.production.example`
- `backup.sh`, `restore.sh`, `smoke.sh`, `verify-static.mjs`
- `deploy/servicecheck/README.md`
- `static-verification.json` and `readiness-verification.json`
- `browser-verification.json`, `01-public-demo-notice.png` and `02-settings-safety-notice.png`
- `capture-browser-evidence.mjs` for repeatable desktop evidence

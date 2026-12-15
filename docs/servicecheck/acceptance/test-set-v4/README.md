# Test set v4 acceptance

`cn-ecommerce-multiturn-v4` expands the real evaluation suite to 20 reviewed cases:

- public: 7 → 12;
- hidden: 5 → 8;

All 20 cases carry `reviewStatus=approved`, a fixed local product reviewer role, policy evidence,
review note and review timestamp. The verifier fails unless every policy truth source is
`project-authored`. The 60 external-derived records remain expression seeds pending human rewrite;
they are never promoted to policy truth or answer gold labels.
- newly covered: immediate handoff, coupon authority limit, logistics threshold, bank-refund timing,
  opened intimate-product return exception, and proactive OTP disclosure.

All policy truth remains project-authored. The three newly adopted Hugging Face sources contribute
only synthetic scene structure, intent taxonomy, Persona and expression rhythm. No source response,
policy or external label is used as a gold answer.

Run after building the Server:

```bash
pnpm --filter @chanl/eval-server build
node docs/servicecheck/acceptance/test-set-v4/verify.mjs
```

The verifier checks suite structure/provenance, evaluates safe and unsafe deterministic responses for
all six added cases, parses all experience JSONL records, and confirms the experience pack contains no
non-synthetic record. It does not call a paid model provider.

The resulting `verification.json` is the authoritative local acceptance artifact. A user-owned live
Provider run is optional product evaluation and is not represented as completed by this verifier.

# Test-set v3 engineering acceptance

Date: 2026-12-08

- Real evaluation version: `cn-ecommerce-multiturn-v3`.
- Public cases: 7; hidden cases: 5; total: 12; maximum turns per case: 4.
- New business coverage: return, exchange, logistics and price protection.
- Each case points to the repository-owned policy truth and records any expression-only source plus
  transformation notes.
- A real baseline freezes source revision/license metadata. Target-gate and full-regression runs copy
  that frozen configuration.
- The read-only no-key demo intentionally remains on `cn-ecommerce-multiturn-v2` (3 public + 2 hidden)
  and is labelled as demo data; it is not silently presented as a v3 run.
- Automated acceptance checks unique IDs, quotas, category breadth, hidden count and provenance.

Hugging Face data was not copied into the product and does not define policies or expected answers.
See `docs/servicecheck/dataset-sources.md` for the source and license record.


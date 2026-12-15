# ServiceCheck dataset provenance

Public datasets are inputs to scenario ideation, wording diversity, persona design, and behavior
taxonomy only. They are not policy truth, answer keys, or hidden-test content. ServiceCheck's
`policy_facts`, required/forbidden behaviors, Critical rules, and expected outcomes are authored and
reviewed inside this project against the fictional merchant policy used by the demo.

The machine-readable manifest in `data-sources.json` pins the observed Hugging Face revision,
license, intended use, and transformation. Before any raw record is imported, the importer must:

1. select only ecommerce-relevant customer-side language;
2. remove identifiers and reject records containing unredacted personal data;
3. map the source scene to ServiceCheck's versioned taxonomy;
4. retain source dataset ID, source record ID, revision, and license;
5. keep the derived case in the public/development pool until a human supplies policy truth and
   reviews every required, forbidden, and Critical rule;
6. never move a public source record verbatim into the hidden regression set.

No raw third-party dataset is vendored in the repository at Stage 3. This keeps the core product
slice reproducible without network access while the reviewed conversion pipeline is built in the
evaluation stage.

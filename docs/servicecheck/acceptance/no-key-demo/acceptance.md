# No-key demo acceptance evidence

Date: 2026-12-05  
Viewport: desktop, ServiceCheck local workspace

Path tested:

1. Open `http://localhost:3010/projects` with no configured model credential.
2. Confirm the project card says `演示项目 · 无需 Key`.
3. Open `电商售后客服示例`.
4. Confirm the page automatically displays a completed demo baseline labelled
   `演示数据 · 未调用真实模型`.
5. Confirm public cases show dialogue text, evidence, turn count, latency, Token and termination
   reason.
6. Confirm hidden cases expose only `passed / total / Critical` aggregate values.
7. Confirm the optimizer section shows diagnosis, added and removed Prompt lines, `Fixed = 2`,
   `Regression = 1`, and `Critical = 1`.
8. Confirm the human decision says the candidate was rejected because the compensation case
   regressed to a Critical failure.
9. Confirm demo records are labelled read-only and the only run action without a credential is the
   link to `/settings`.

Observed result: all checks passed in the in-app browser. The screenshot in this directory is a
full-page capture of the same state.

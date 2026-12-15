# Named provider acceptance

Engineering acceptance for the fixed-endpoint provider profiles added on 2026-12-10.

- OpenAI and Anthropic remain available.
- DeepSeek uses only `https://api.deepseek.com` and allowlists `deepseek-flash` and
  `deepseek-v4-pro`.
- Alibaba Cloud Model Studio uses separate China mainland and international credential slots.
  Each slot maps to its own fixed official DashScope host and never falls back across regions.
- Project creation freezes provider, endpoint profile and model. Custom Base URL/host fields are
  rejected by the server and are not present in the UI.
- Live calls remain pending because no user-owned API Key is stored in this repository or test run.

Official references used for the frozen profiles:

- DeepSeek first API call and current model names: <https://api-docs.deepseek.com/>
- Alibaba Cloud Model Studio OpenAI compatibility and region hosts:
  <https://help.aliyun.com/en/model-studio/compatibility-of-openai-with-dashscope>

Run `node capture-browser-evidence.mjs` while the local API and Dashboard are running. The script
does not enter a credential and verifies the product choices without making a provider call.

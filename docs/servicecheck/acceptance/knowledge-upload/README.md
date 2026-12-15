# Knowledge upload acceptance

This acceptance slice verifies the real multipart API and the immutable project snapshot without using a model API key.

Run while the local API is available on port 18005:

```bash
node docs/servicecheck/acceptance/knowledge-upload/verify.mjs
```

The script covers TXT, Markdown, selectable-text PDF, textless PDF, forged MIME/extension, the 2 MB limit, 50,000-character storage truncation, 20,000-character injection truncation, and creation of an immutable knowledge-base v1. It writes the redacted evidence to `result.json`.

Product page path: `http://localhost:3010/projects` → `新建项目` → `上传 TXT、Markdown 或 PDF`.

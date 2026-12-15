import { writeFile } from 'node:fs/promises';

const api = process.env.SERVICECHECK_ACCEPTANCE_API || 'http://localhost:18005/api/v1';
const checks = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function json(response) {
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

const bootstrap = await fetch(`${api}/workspace`);
assert(bootstrap.ok, '匿名工作区初始化失败');
const cookie = bootstrap.headers.get('set-cookie')?.split(';')[0];
assert(cookie, '匿名工作区没有返回签名 Cookie');

async function upload(name, type, bytes) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  return json(await fetch(`${api}/servicecheck/knowledge-files/parse`, {
    method: 'POST',
    headers: { cookie },
    body: form,
  }));
}

async function expectUpload(name, type, bytes, expectedStatus, expectedMessage) {
  const result = await upload(name, type, bytes);
  assert(result.response.status === expectedStatus, `${name} 预期 HTTP ${expectedStatus}，实际 ${result.response.status}`);
  const serialized = JSON.stringify(result.body);
  if (expectedMessage) assert(serialized.includes(expectedMessage), `${name} 缺少中文提示：${expectedMessage}`);
  checks.push({ name, status: result.response.status, message: result.body.message || '解析成功' });
  return result.body;
}

const txt = await expectUpload('退款政策.txt', 'text/plain', '# 退款\n原路退回。', 201);
assert(txt.mimeType === 'text/plain' && txt.content.includes('原路退回'), 'TXT 解析结果错误');

const md = await expectUpload('售后政策.md', 'text/markdown', '# 售后\n- 七天无理由', 201);
assert(md.mimeType === 'text/markdown' && md.content.includes('七天无理由'), 'Markdown 解析结果错误');

const pdfBytes = minimalPdf('ServiceCheck selectable policy');
const pdf = await expectUpload('政策.pdf', 'application/pdf', pdfBytes, 201);
assert(pdf.pageCount === 1 && pdf.content.includes('ServiceCheck selectable policy'), '文本 PDF 解析结果错误');

await expectUpload('扫描件.pdf', 'application/pdf', minimalPdf(''), 400, '扫描版 PDF 请先完成 OCR');
await expectUpload('伪造类型.txt', 'application/pdf', 'fake', 400, '文件类型与扩展名不一致');
await expectUpload('伪造扩展.pdf', 'application/pdf', 'not a pdf', 400, '内容不是有效的 PDF');
await expectUpload('超大文件.txt', 'text/plain', new Uint8Array(2 * 1024 * 1024 + 1), 413, '知识库文件不能超过 2 MB');

const longText = '售后规则。'.repeat(11_000);
const long = await expectUpload('超长政策.md', 'text/markdown', longText, 201);
assert(long.originalCharCount === longText.length, '未保留原始字符数');
assert(long.charCount === 50_000 && long.storageTruncated === true, '未按 50,000 字符截断保存');
assert(long.injectionCharCount === 20_000 && long.willTruncateForInjection === true, '未按 20,000 字符截断注入');

const create = await json(await fetch(`${api}/servicecheck/projects`, {
  method: 'POST',
  headers: { cookie, 'content-type': 'application/json' },
  body: JSON.stringify({
    name: `上传验收项目-${Date.now()}`,
    description: '自动验收创建；未调用真实模型',
    prompt: '你是中文电商客服，只能依据知识库回答。',
    knowledgeContent: long.content,
    knowledgeSourceName: long.sourceName,
    knowledgeMimeType: long.mimeType,
    knowledgeOriginalCharCount: long.originalCharCount,
  }),
}));
assert(create.response.status === 201, `项目创建失败：${JSON.stringify(create.body)}`);
const detail = create.body;
assert(detail.knowledgeBaseVersion.version === 1, '初始知识库没有冻结为 v1');
assert(detail.knowledgeBaseVersion.content.length === 50_000, '不可变快照保存长度错误');
assert(detail.knowledgeBaseVersion.originalCharCount === longText.length, '不可变快照原始长度错误');
assert(detail.knowledgeBaseVersion.storageTruncated === true, '不可变快照缺少保存截断标记');
assert(detail.knowledgeBaseVersion.injectedCharCount === 20_000, '不可变快照注入长度错误');

const versions = await json(await fetch(`${api}/servicecheck/projects/${detail.project.id}/knowledge-base-versions`, {
  headers: { cookie },
}));
assert(versions.response.ok && versions.body.knowledgeBaseVersions.length === 1, '知识库版本列表错误');
assert(versions.body.knowledgeBaseVersions[0].contentHash === detail.knowledgeBaseVersion.contentHash, '版本列表未引用同一不可变快照');
checks.push({
  name: '创建项目并冻结知识库 v1',
  status: create.response.status,
  projectId: detail.project.id,
  knowledgeVersionId: detail.knowledgeBaseVersion.id,
});

const result = {
  verifiedAt: new Date().toISOString(),
  api,
  workspaceCookie: 'redacted',
  checks,
  truncation: {
    originalCharCount: long.originalCharCount,
    storedCharCount: long.charCount,
    injectedCharCount: long.injectionCharCount,
  },
};

const output = new URL('./result.json', import.meta.url);
await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));

function minimalPdf(text) {
  const escaped = text.replace(/([()\\])/g, '\\$1');
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'binary');
}

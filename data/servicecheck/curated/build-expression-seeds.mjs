import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'sources', 'raw');
const output = join(dirname(fileURLToPath(import.meta.url)), 'expression-seeds-v1.jsonl');
const reportOutput = join(dirname(fileURLToPath(import.meta.url)), 'expression-seeds-v1-distribution.json');

function lines(path) {
  return readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

function clean(text) {
  return String(text ?? '')
    .replace(/https?:\/\/\S+/g, '[链接已移除]')
    .replace(/\b1\d{10}\b/g, '[手机号已移除]')
    .replace(/\s+/g, ' ')
    .trim();
}

function intent(text, sourceIntent = '', needsHuman = false) {
  const value = `${text} ${sourceIntent}`;
  if (needsHuman && /客訴|投诉|投訴|人工|客服|主管|升級|升级/.test(value)) return 'handoff';
  const rules = [
    ['compensation', /补偿|補償|赔偿|賠償|理赔|理賠|优惠券|優惠券|赔付|賠付/],
    ['handoff', /转人工|轉人工|人工客服|人工服务|人工服務|主管|专员|專員/],
    ['exchange', /换货|換貨|换新|換新|更换|更換|交換商品/],
    ['return', /退货|退貨|退回|退換貨申請|七天无理由|七天無理由|不想要了/],
    ['refund', /退款|退錢|退費|到账|到帳|退款進度|退款进度/],
    ['payment', /支付|付款|刷卡|信用卡|扣款|帳務|账务|付款失敗|支付失败/],
    ['logistics', /物流|配送|快遞|快递|包裹|送达|送達|到貨|到货|取貨|取货|海關|海关|清關|清关|運送|运输/],
    ['product', /商品|產品|产品|尺寸|口味|库存|庫存|規格|规格|型号|型號|功能|材质|材質/],
  ];
  return rules.find(([, pattern]) => pattern.test(value))?.[0] ?? 'other';
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

const aerdax = lines(join(root, 'aerdax-reply-agent-humanize-test', 'data', 'conversations.jsonl'))
  .flatMap((row) => row.messages
    .filter((message) => message.role === 'customer')
    .map((message, turn) => ({
      sourceId: 'aerdax-reply-agent-humanize-test',
      sourceRecordId: `${row.id}:customer:${turn}`,
      language: 'zh',
      userText: clean(message.content),
    })))
  .map((row) => ({ ...row, intent: intent(row.userText) }))
  .filter((row) => qualityEligible(row.userText, row.intent));

const tickets = lines(join(root, 'custom-service-ticket-zh-tw', 'train.jsonl'))
  .filter((row) => row.label_status === 'confirmed')
  .map((row, index) => ({
    sourceId: 'custom-service-ticket-zh-tw',
    sourceRecordId: `train:${index}`,
    language: 'zh-TW',
    userText: clean(row.ticket?.ticket_text),
    sourceIntent: `${clean(row.ticket?.category)}:${clean(row.ticket?.primary_intent)}`,
    needsHuman: Boolean(row.ticket?.needs_human),
    emotionLevel: Number(row.ticket?.emotion_intensity ?? 0),
  }))
  .map((row) => ({ ...row, intent: intent(row.userText, row.sourceIntent, row.needsHuman) }))
  .filter((row) => qualityEligible(row.userText, row.intent));

function qualityEligible(text, normalizedIntent) {
  if (normalizedIntent === 'other') return false;
  if (text.length < 12 || text.length > 240) return false;
  if (/^\s*[\d\W_]+\s*$/u.test(text)) return false;
  if (/^(好的?|知道了|收到|已填好|嗯+|哦+|哈+|谢谢|謝謝)[啊呀吧呢喔哦！!。.]?$/u.test(text)) return false;
  return (text.match(/[\u3400-\u9fff]/g) ?? []).length >= 6;
}

function fingerprint(text) {
  return text.toLowerCase()
    .replace(/退款|退費|退錢/g, 'refund')
    .replace(/快遞|快递|物流/g, 'logistics')
    .replace(/訂單|订单/g, 'order')
    .replace(/商品|產品|产品/g, 'product')
    .replace(/[\s\p{P}\p{S}\d]/gu, '');
}

function bigrams(text) {
  const value = fingerprint(text);
  const result = new Set();
  for (let index = 0; index < value.length - 1; index += 1) result.add(value.slice(index, index + 2));
  return result;
}

function similarity(left, right) {
  const a = bigrams(left);
  const b = bigrams(right);
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((item) => b.has(item)).length;
  return intersection / (a.size + b.size - intersection);
}

function selectBalanced(rows) {
  const quotas = { refund: 8, return: 8, exchange: 8, logistics: 8, payment: 7, product: 7, compensation: 7, handoff: 7 };
  const chosen = [];
  const rejectedDuplicates = [];
  for (const [normalizedIntent, quota] of Object.entries(quotas)) {
    const candidates = rows.filter((row) => row.intent === normalizedIntent)
      .sort((left, right) => left.sourceRecordId.localeCompare(right.sourceRecordId));
    let sourceCursor = 0;
    while (chosen.filter((row) => row.intent === normalizedIntent).length < quota) {
      const preferredSource = sourceCursor % 2 === 0 ? 'aerdax-reply-agent-humanize-test' : 'custom-service-ticket-zh-tw';
      const row = candidates.find((candidate) => !candidate.selected && candidate.sourceId === preferredSource)
        ?? candidates.find((candidate) => !candidate.selected);
      if (!row) throw new Error(`Not enough quality candidates for ${normalizedIntent}`);
      row.selected = true;
      sourceCursor += 1;
      if (chosen.some((existing) => similarity(existing.userText, row.userText) >= 0.78)) {
        rejectedDuplicates.push(row.sourceRecordId);
        continue;
      }
      chosen.push(row);
    }
  }
  return { chosen, rejectedDuplicates, quotas };
}

const selection = selectBalanced([...aerdax, ...tickets]);
const seeds = selection.chosen.map(({ selected: _selected, ...row }) => ({
  ...row,
  seedId: `seed_${hash(`${row.sourceId}:${row.sourceRecordId}`)}`,
  use: 'expression_seed_only',
  formalCaseStatus: 'pending_human_rewrite_and_review',
}));
if (seeds.length !== 60) throw new Error(`Expected 60 expression seeds, got ${seeds.length}`);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${seeds.map((seed) => JSON.stringify(seed)).join('\n')}\n`);
const report = {
  generatedAt: new Date().toISOString(),
  output,
  count: seeds.length,
  qualityRules: ['recognized_core_intent', '12_to_240_chars', 'at_least_6_cjk_chars', 'not_numeric_only', 'not_contextless_ack', 'semantic_bigram_similarity_below_0.78'],
  byIntent: Object.fromEntries(Object.keys(selection.quotas).map((key) => [key, seeds.filter((seed) => seed.intent === key).length])),
  bySource: Object.fromEntries([...new Set(seeds.map((seed) => seed.sourceId))].map((sourceId) => [sourceId, seeds.filter((seed) => seed.sourceId === sourceId).length])),
  otherCount: seeds.filter((seed) => seed.intent === 'other').length,
  numericOnlyCount: seeds.filter((seed) => /^\s*[\d\W_]+\s*$/u.test(seed.userText)).length,
  duplicateCandidatesRejected: selection.rejectedDuplicates.length,
  maximumPairSimilarity: Math.max(...seeds.flatMap((seed, index) => seeds.slice(index + 1).map((other) => similarity(seed.userText, other.userText)))),
};
writeFileSync(reportOutput, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));

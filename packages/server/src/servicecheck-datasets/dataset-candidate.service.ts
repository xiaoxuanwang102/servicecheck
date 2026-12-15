import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

interface SourceManifestRecord {
  id: string;
  sourceUrl: string;
  revision: string;
  localPath: string;
  languages: string[];
  type: string[];
  license: string;
  size: Record<string, number>;
  allowedUse: string;
  forbiddenUse: string;
}

export interface DatasetCandidate {
  seedId: string;
  sourceId: string;
  sourceRecordId: string;
  language: string;
  userText: string;
  intent: string;
  emotionLevel?: number;
  use: 'expression_seed_only';
  formalCaseStatus: 'pending_human_rewrite_and_review';
}

@Injectable()
export class DatasetCandidateService {
  private readonly dataRoot = this.resolveDataRoot();
  private readonly manifestPath = join(this.dataRoot, 'sources', 'manifests', 'sources.json');
  private readonly seedsPath = join(this.dataRoot, 'curated', 'expression-seeds-v1.jsonl');

  listSources() {
    const manifest = this.readManifest();
    return manifest.datasets.map((source) => {
      const localOnly = source.id === 'sea-ecommerce-customer-support-sample';
      return {
        id: source.id,
        sourceUrl: source.sourceUrl,
        revision: source.revision,
        languages: source.languages,
        purposes: source.type,
        license: source.license,
        recordCount: this.totalRecords(source.size),
        size: source.size,
        allowedUse: source.allowedUse,
        forbiddenUse: source.forbiddenUse,
        available: existsSync(join(this.dataRoot, 'sources', source.localPath)),
        localOnly,
        redistributable: !localOnly,
        formalTruthEligible: source.id === 'meridian-retail-corpus' ? false : false,
        supportedFormats: ['jsonl', 'csv'],
      };
    });
  }

  listCandidates(filters: { sourceId?: string; language?: string; intent?: string; limit?: number }) {
    const limit = Math.min(Math.max(Number(filters.limit ?? 60), 1), 100);
    const sourceIds = new Set(this.readManifest().datasets.map((source) => source.id));
    if (filters.sourceId && !sourceIds.has(filters.sourceId)) {
      throw new NotFoundException('未找到这个数据来源，请刷新后重试。');
    }
    const candidates = this.readSeeds().filter((candidate) =>
      (!filters.sourceId || candidate.sourceId === filters.sourceId)
      && (!filters.language || candidate.language === filters.language)
      && (!filters.intent || candidate.intent === filters.intent));
    return {
      candidates: candidates.slice(0, limit),
      total: candidates.length,
      policyNotice: '这些内容只用于表达、情绪和多轮行为种子，不是政策真值、期望答案或正式测试案例。',
      formalCaseStatus: 'pending_human_rewrite_and_review',
    };
  }

  parseUpload(file?: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
    if (!file) throw new BadRequestException('请选择 JSONL 或 CSV 文件。');
    if (file.size > 2 * 1024 * 1024) throw new BadRequestException('文件不能超过 2 MB。');
    const extension = extname(file.originalname).toLowerCase();
    if (!['.jsonl', '.csv'].includes(extension)) {
      throw new BadRequestException('仅支持 .jsonl 或 .csv 文件。');
    }
    const text = file.buffer.toString('utf8');
    const records = extension === '.jsonl' ? this.parseJsonl(text) : this.parseCsv(text);
    const candidates = records.slice(0, 100).map((record, index) => this.toPreview(record, index));
    return {
      filename: file.originalname,
      format: extension.slice(1),
      totalRecords: records.length,
      previewedRecords: candidates.length,
      candidates,
      persisted: false,
      policyNotice: '本次仅在内存中预览，未写入正式测试集。政策事实和金标必须经过人工改写与审核。',
    };
  }

  private readManifest(): { datasets: SourceManifestRecord[] } {
    if (!existsSync(this.manifestPath)) throw new NotFoundException('本地数据源清单不存在。');
    return JSON.parse(readFileSync(this.manifestPath, 'utf8')) as { datasets: SourceManifestRecord[] };
  }

  private resolveDataRoot() {
    const candidates = [
      process.env.SERVICECHECK_DATA_ROOT,
      resolve(process.cwd(), 'data', 'servicecheck'),
      resolve(process.cwd(), '..', '..', 'data', 'servicecheck'),
    ].filter((value): value is string => Boolean(value));
    return candidates.find((candidate) => existsSync(join(candidate, 'sources', 'manifests', 'sources.json')))
      ?? candidates[0];
  }

  private readSeeds(): DatasetCandidate[] {
    if (!existsSync(this.seedsPath)) throw new NotFoundException('尚未生成 60 条中文表达种子。');
    return readFileSync(this.seedsPath, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as DatasetCandidate);
  }

  private totalRecords(size: Record<string, number>) {
    return size.total ?? size.rows ?? size.sourceRows ?? size.sampleRows ?? size.conversations ?? size.heldoutCases ?? 0;
  }

  private parseJsonl(text: string): Record<string, unknown>[] {
    try {
      return text.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
    } catch {
      throw new BadRequestException('JSONL 格式无法解析，请确认每一行都是完整 JSON 对象。');
    }
  }

  private parseCsv(text: string): Record<string, unknown>[] {
    const rows = this.csvRows(text);
    if (rows.length < 2) throw new BadRequestException('CSV 至少需要表头和一行数据。');
    const headers = rows[0].map((value) => value.trim());
    return rows.slice(1).map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])));
  }

  private csvRows(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i += 1; continue; }
      if (char === '"') { quoted = !quoted; continue; }
      if (char === ',' && !quoted) { row.push(cell); cell = ''; continue; }
      if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && text[i + 1] === '\n') i += 1;
        row.push(cell); cell = '';
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
        continue;
      }
      cell += char;
    }
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
    if (quoted) throw new BadRequestException('CSV 引号没有正确闭合。');
    return rows;
  }

  private toPreview(record: Record<string, unknown>, index: number) {
    const raw = record.userText ?? record.customer_message ?? record.ticket_text ?? record.text ?? record.message ?? record.query;
    const userText = String(raw ?? '').trim();
    if (!userText) throw new BadRequestException(`第 ${index + 1} 条记录缺少用户文本字段。`);
    return {
      sourceRecordId: String(record.id ?? record.sourceRecordId ?? `upload:${index + 1}`),
      language: String(record.language ?? 'unknown'),
      intent: String(record.intent ?? record.primary_intent ?? 'unclassified'),
      userText: userText.slice(0, 1000),
      use: 'expression_seed_only',
      formalCaseStatus: 'pending_human_rewrite_and_review',
    };
  }
}

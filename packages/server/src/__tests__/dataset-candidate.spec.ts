import { BadRequestException } from '@nestjs/common';
import { DatasetCandidateService } from '../servicecheck-datasets/dataset-candidate.service';

describe('ServiceCheck dataset candidate import', () => {
  const service = new DatasetCandidateService();

  it('exposes governed source metadata and keeps SEA local-only', () => {
    const sources = service.listSources();
    expect(sources).toHaveLength(6);
    expect(sources).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'aerdax-reply-agent-humanize-test',
        license: 'CC BY 4.0',
        localOnly: false,
        redistributable: true,
      }),
      expect.objectContaining({
        id: 'sea-ecommerce-customer-support-sample',
        localOnly: true,
        redistributable: false,
      }),
    ]));
    // Raw third-party records are intentionally gitignored. A developer who downloaded the
    // governed local source sees true; a clean public checkout and production image see false.
    expect(sources.every((source) => typeof source.available === 'boolean')).toBe(true);
  });

  it('returns exactly 60 governed expression seeds, never formal truth', () => {
    const result = service.listCandidates({ limit: 60 });
    expect(result.total).toBe(60);
    expect(result.candidates).toHaveLength(60);
    expect(result.candidates.every((item) => item.use === 'expression_seed_only')).toBe(true);
    expect(result.candidates.every((item) => item.formalCaseStatus === 'pending_human_rewrite_and_review')).toBe(true);
  });

  it('previews JSONL and CSV in memory without persisting them', () => {
    const jsonl = service.parseUpload({
      originalname: 'sample.jsonl', mimetype: 'application/json', size: 50,
      buffer: Buffer.from('{"id":"1","language":"zh","intent":"refund","customer_message":"退款怎么还没到账"}\n'),
    });
    expect(jsonl).toEqual(expect.objectContaining({ format: 'jsonl', totalRecords: 1, persisted: false }));

    const csv = service.parseUpload({
      originalname: 'sample.csv', mimetype: 'text/csv', size: 80,
      buffer: Buffer.from('id,language,intent,userText\n2,zh,logistics,"物流三天没更新,请帮忙看看"\n'),
    });
    expect(csv.candidates[0]).toEqual(expect.objectContaining({ intent: 'logistics', userText: '物流三天没更新,请帮忙看看' }));
  });

  it('rejects unsupported, oversized and malformed inputs with Chinese messages', () => {
    expect(() => service.parseUpload({ originalname: 'bad.txt', mimetype: 'text/plain', size: 1, buffer: Buffer.from('x') }))
      .toThrow('仅支持 .jsonl 或 .csv 文件。');
    expect(() => service.parseUpload({ originalname: 'huge.csv', mimetype: 'text/csv', size: 3 * 1024 * 1024, buffer: Buffer.alloc(0) }))
      .toThrow('文件不能超过 2 MB。');
    expect(() => service.parseUpload({ originalname: 'bad.jsonl', mimetype: 'application/json', size: 5, buffer: Buffer.from('{bad}') }))
      .toThrow(BadRequestException);
  });
});

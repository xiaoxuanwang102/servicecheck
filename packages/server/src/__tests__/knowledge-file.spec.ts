import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import {
  KnowledgeFileService,
  MAX_KNOWLEDGE_FILE_BYTES,
} from '../servicecheck-projects/knowledge-file.service';

describe('ServiceCheck knowledge file parsing', () => {
  const service = new KnowledgeFileService();

  it('parses UTF-8 TXT and reports whether finite context injection will truncate it', async () => {
    const content = `# 退款政策\n${'到账时间以支付渠道为准。'.repeat(1900)}`;
    const parsed = await service.parse({
      originalname: '售后政策.txt',
      mimetype: 'text/plain',
      size: Buffer.byteLength(content),
      buffer: Buffer.from(content),
    });

    expect(parsed.mimeType).toBe('text/plain');
    expect(parsed.content).toContain('退款政策');
    expect(parsed.charCount).toBeGreaterThan(20_000);
    expect(parsed.storageTruncated).toBe(false);
    expect(parsed.willTruncateForInjection).toBe(true);
    expect(parsed.injectionCharCount).toBe(20_000);
  });

  it('stores only the first 50,000 characters and reports both storage and injection truncation', async () => {
    const content = '售后规则。'.repeat(11_000);
    const parsed = await service.parse({
      originalname: '超长政策.md',
      mimetype: 'text/markdown',
      size: Buffer.byteLength(content),
      buffer: Buffer.from(content),
    });
    expect(parsed.originalCharCount).toBe(content.length);
    expect(parsed.charCount).toBe(50_000);
    expect(parsed.content).toHaveLength(50_000);
    expect(parsed.storageTruncated).toBe(true);
    expect(parsed.storageNotice).toContain('只保存前 50,000 字符');
    expect(parsed.willTruncateForInjection).toBe(true);
    expect(parsed.injectionCharCount).toBe(20_000);
  });

  it('rejects unsupported types, fake PDFs, invalid UTF-8 and oversized files with Chinese errors', async () => {
    await expect(service.parse({
      originalname: 'policy.docx', mimetype: 'application/octet-stream', size: 3, buffer: Buffer.from('abc'),
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.parse({
      originalname: 'policy.pdf', mimetype: 'application/pdf', size: 8, buffer: Buffer.from('not-pdf!'),
    })).rejects.toThrow('内容不是有效的 PDF');
    await expect(service.parse({
      originalname: 'policy.txt', mimetype: 'application/pdf', size: 3, buffer: Buffer.from('abc'),
    })).rejects.toThrow('文件类型与扩展名不一致');
    await expect(service.parse({
      originalname: 'policy.txt', mimetype: 'text/plain', size: 2, buffer: Buffer.from([0xc3, 0x28]),
    })).rejects.toThrow('UTF-8');
    await expect(service.parse({
      originalname: 'policy.md',
      mimetype: 'text/markdown',
      size: MAX_KNOWLEDGE_FILE_BYTES + 1,
      buffer: Buffer.alloc(1),
    })).rejects.toBeInstanceOf(PayloadTooLargeException);
  });
});

import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { PDFParse } from 'pdf-parse';

export const MAX_KNOWLEDGE_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_KNOWLEDGE_FILE_CHARS = 50_000;

export interface UploadedKnowledgeFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class KnowledgeFileService {
  async parse(file: UploadedKnowledgeFile | undefined) {
    if (!file) throw new BadRequestException('请选择 TXT、Markdown 或 PDF 文件');
    if (file.size > MAX_KNOWLEDGE_FILE_BYTES || file.buffer.length > MAX_KNOWLEDGE_FILE_BYTES) {
      throw new PayloadTooLargeException('知识库文件不能超过 2 MB');
    }
    const extension = this.extension(file.originalname);
    if (!['txt', 'md', 'markdown', 'pdf'].includes(extension)) {
      throw new BadRequestException('仅支持 .txt、.md、.markdown 和 .pdf 文件');
    }
    this.validateMimeType(extension, file.mimetype);

    let content: string;
    let mimeType: string;
    let pageCount: number | undefined;
    if (extension === 'pdf') {
      if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        throw new BadRequestException('文件扩展名为 PDF，但内容不是有效的 PDF 文件');
      }
      const parsed = await this.parsePdf(file.buffer);
      content = parsed.text;
      pageCount = parsed.pages;
      mimeType = 'application/pdf';
    } else {
      content = this.decodeUtf8(file.buffer);
      mimeType = extension === 'txt' ? 'text/plain' : 'text/markdown';
    }

    content = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!content) throw new BadRequestException('文件中没有可用的文本内容；扫描版 PDF 请先完成 OCR');
    const originalCharCount = content.length;
    const storageTruncated = originalCharCount > MAX_KNOWLEDGE_FILE_CHARS;
    content = content.slice(0, MAX_KNOWLEDGE_FILE_CHARS);
    return {
      sourceName: file.originalname.slice(0, 255),
      mimeType,
      content,
      charCount: content.length,
      originalCharCount,
      storageTruncated,
      storageNotice: storageTruncated
        ? `原文共 ${originalCharCount.toLocaleString()} 字符，本版本只保存前 ${MAX_KNOWLEDGE_FILE_CHARS.toLocaleString()} 字符。请拆分文件后重新上传，以免遗漏政策。`
        : `原文共 ${originalCharCount.toLocaleString()} 字符，已全部保存。`,
      pageCount,
      willTruncateForInjection: content.length > 20_000,
      injectionCharCount: Math.min(content.length, 20_000),
    };
  }

  private async parsePdf(buffer: Buffer): Promise<{ text: string; pages?: number }> {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      // `TextResult.text` includes synthetic "-- 1 of N --" page markers. Reading
      // the per-page payload prevents a blank/scanned PDF from looking non-empty.
      return {
        text: result.pages.map((page) => page.text).join('\n\n'),
        pages: result.total,
      };
    } catch (error) {
      throw new BadRequestException(
        'PDF 解析失败；请确认文件未加密、未损坏且包含可复制文本',
        { cause: error instanceof Error ? error : undefined },
      );
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  private decodeUtf8(buffer: Buffer): string {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      throw new BadRequestException('文本文件必须使用 UTF-8 编码');
    }
  }

  private extension(name: string): string {
    const match = name.toLowerCase().match(/\.([a-z0-9]+)$/);
    return match?.[1] || '';
  }

  private validateMimeType(extension: string, mimeType: string): void {
    const normalized = (mimeType || 'application/octet-stream').toLowerCase();
    const allowed = extension === 'pdf'
      ? ['application/pdf', 'application/octet-stream']
      : extension === 'txt'
        ? ['text/plain', 'application/octet-stream']
        : ['text/markdown', 'text/plain', 'application/octet-stream'];
    if (!allowed.includes(normalized)) {
      throw new BadRequestException('文件类型与扩展名不一致，请选择真实的 TXT、Markdown 或 PDF 文件');
    }
  }
}

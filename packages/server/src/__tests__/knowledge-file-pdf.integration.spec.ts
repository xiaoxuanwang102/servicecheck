import { KnowledgeFileService } from '../servicecheck-projects/knowledge-file.service';

describe('ServiceCheck PDF knowledge parsing integration', () => {
  it('extracts selectable text and a page count from a real PDF buffer', async () => {
    const service = new KnowledgeFileService();
    const buffer = minimalPdf('Hello ServiceCheck PDF');
    const parsed = await service.parse({
      originalname: 'policy.pdf',
      mimetype: 'application/pdf',
      size: buffer.length,
      buffer,
    });

    expect(parsed.mimeType).toBe('application/pdf');
    expect(parsed.content).toContain('Hello ServiceCheck PDF');
    expect(parsed.pageCount).toBe(1);
  });

  it('rejects a valid but textless PDF with an OCR recovery hint', async () => {
    const service = new KnowledgeFileService();
    const buffer = minimalPdf('');
    await expect(service.parse({
      originalname: 'scan.pdf',
      mimetype: 'application/pdf',
      size: buffer.length,
      buffer,
    })).rejects.toThrow('扫描版 PDF 请先完成 OCR');
  });
});

function minimalPdf(text: string): Buffer {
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
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  body += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'binary');
}

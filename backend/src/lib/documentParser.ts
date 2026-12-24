import fs from 'fs/promises';
import path from 'path';
import { parse as parseCsv } from 'csv-parse/sync';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { sanitizeUntrustedText } from './sanitize.js';

export async function extractDocumentText(
  filePath: string,
  mimeType: string,
  originalName: string
): Promise<string> {
  const ext = path.extname(originalName).toLowerCase();
  const buffer = await fs.readFile(filePath);

  if (mimeType === 'application/pdf' || ext === '.pdf') {
    // Dynamic import to avoid pdf-parse test-file initialization issue in some builds
    const pdfParse = (await import('pdf-parse')).default;
    const data = await pdfParse(buffer);
    return sanitizeUntrustedText(data.text || '');
  }

  if (
    mimeType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === '.docx'
  ) {
    const result = await mammoth.extractRawText({ buffer });
    return sanitizeUntrustedText(result.value || '');
  }

  if (mimeType === 'text/csv' || ext === '.csv') {
    const records = parseCsv(buffer.toString('utf-8'), {
      columns: true,
      skip_empty_lines: true,
    });
    return sanitizeUntrustedText(JSON.stringify(records.slice(0, 200), null, 2));
  }

  if (
    mimeType ===
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mimeType === 'application/vnd.ms-excel' ||
    ext === '.xlsx' ||
    ext === '.xls'
  ) {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheetsText: string[] = [];
    for (const sheetName of workbook.SheetNames.slice(0, 5)) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet).slice(0, 150);
      sheetsText.push(`Sheet: ${sheetName}\n${JSON.stringify(rows, null, 2)}`);
    }
    return sanitizeUntrustedText(sheetsText.join('\n\n'));
  }

  if (mimeType.startsWith('text/') || ext === '.txt' || ext === '.md') {
    return sanitizeUntrustedText(buffer.toString('utf-8'));
  }

  if (mimeType.startsWith('image/')) {
    return `[Image uploaded: ${originalName} (${mimeType}, ${buffer.length} bytes)]`;
  }

  return `[Uploaded file: ${originalName}]`;
}

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { AgentAttachment, AttachmentIngestReport } from '@shared/types';
import type { AgentRepository } from '@main/db/repositories/agent-repo';

export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
export const TEXT_CODE_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.csv', '.tsv',
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.rb', '.go', '.rs',
  '.java', '.kt', '.swift', '.c', '.cpp', '.cc', '.h', '.hpp',
  '.html', '.htm', '.css', '.scss', '.xml', '.svg', '.yaml', '.yml',
  '.toml', '.ini', '.conf', '.sql', '.sh', '.zsh', '.log', '.env.example'
]);

export const DEFAULT_EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'out',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.cache',
  '.turbo'
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PDF_STREAM_INFLATED_BYTES = 2 * 1024 * 1024;
const MAX_PDF_TOTAL_INFLATED_BYTES = 8 * 1024 * 1024;
const MAX_PDF_STREAMS = 200;
const MAX_STORED_TEXT_CHARS = 350_000;
const MAX_FOLDER_FILES = 120;
const MAX_FOLDER_TEXT_CHARS = 350_000;

export function hasPdfSignature(buf: Buffer): boolean {
  if (buf.length < 5) return false;
  return buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

export function hasValidImageSignature(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return true;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // GIF87a / GIF89a
  const gif = buf.subarray(0, 6).toString('ascii');
  if (gif === 'GIF87a' || gif === 'GIF89a') return true;
  // WEBP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  return false;
}

function sanitizeExtractedText(raw: string): string {
  return raw
    .replace(/\0/g, '')
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .slice(0, MAX_STORED_TEXT_CHARS);
}

export function sanitizeDisplayName(raw: string): string {
  return path
    .basename(raw)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 140) || 'untitled';
}

function getMimeType(ext: string): string {
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.pdf':
      return 'application/pdf';
    case '.json':
      return 'application/json';
    case '.csv':
      return 'text/csv';
    case '.md':
    case '.markdown':
      return 'text/markdown';
    case '.html':
    case '.htm':
      return 'text/html';
    default:
      return 'text/plain';
  }
}

function looksBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  let nullCount = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) nullCount++;
  }
  return nullCount > 0;
}

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

/**
 * Extracts readable text from a PDF buffer locally (supports uncompressed & FlateDecode streams).
 */
export function extractPdfTextLocal(buf: Buffer): { text: string; pageCount: number } {
  const latin = buf.toString('latin1');
  const pageMatches = latin.match(/\/Type\s*\/Page\b/g);
  const pageCount = pageMatches ? pageMatches.length : 1;

  const extractedChunks: string[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let totalChars = 0;
  let totalInflatedBytes = 0;
  let streamCount = 0;

  while (
    (match = streamRegex.exec(latin)) !== null &&
    totalChars < MAX_STORED_TEXT_CHARS &&
    streamCount < MAX_PDF_STREAMS &&
    totalInflatedBytes < MAX_PDF_TOTAL_INFLATED_BYTES
  ) {
    streamCount += 1;
    const streamRaw = Buffer.from(match[1], 'latin1');
    const remainingBudget = MAX_PDF_TOTAL_INFLATED_BYTES - totalInflatedBytes;
    const maxOut = Math.min(MAX_PDF_STREAM_INFLATED_BYTES, remainingBudget);
    let contentStr = '';
    try {
      const inflated = zlib.inflateSync(streamRaw, { maxOutputLength: maxOut });
      totalInflatedBytes += inflated.length;
      contentStr = inflated.toString('latin1');
    } catch (err) {
      // Stop processing if a stream triggers maxOutputLength (decompression bomb defense)
      if ((err as NodeJS.ErrnoException)?.code === 'ERR_BUFFER_TOO_LARGE') {
        break;
      }
      contentStr = match[1].slice(0, MAX_PDF_STREAM_INFLATED_BYTES);
    }

    if (!contentStr.includes('BT') && !contentStr.includes('Tj') && !contentStr.includes('TJ')) {
      continue;
    }

    const tjMatches = contentStr.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
    const lineParts: string[] = [];
    for (const tm of tjMatches) {
      const decoded = decodePdfLiteralString(tm[1]).trim();
      if (decoded) lineParts.push(decoded);
    }

    const tjArrayMatches = contentStr.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
    for (const am of tjArrayMatches) {
      const inner = am[1];
      const strs = inner.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g);
      const joined: string[] = [];
      for (const s of strs) {
        joined.push(decodePdfLiteralString(s[1]));
      }
      const combined = joined.join('').trim();
      if (combined) lineParts.push(combined);
    }

    if (lineParts.length > 0) {
      const chunk = lineParts.join(' ');
      extractedChunks.push(chunk);
      totalChars += chunk.length;
    }
  }

  let text = extractedChunks.join('\n').replace(/\s+\n/g, '\n').trim();
  if (!text) {
    // Fallback: extract printable ASCII segments outside binary headers
    const fallback = latin
      .replace(/[^\x20-\x7E\n]/g, ' ')
      .replace(/\s{3,}/g, ' ')
      .trim();
    if (fallback.length > 40 && !fallback.startsWith('%PDF')) {
      text = fallback.slice(0, 20_000);
    }
  }
  return { text: sanitizeExtractedText(text), pageCount };
}

function summarizeCsv(text: string): { summary: string; rowCount: number; columns: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headerLine = lines[0] ?? '';
  const delimiter = headerLine.includes('\t') && !headerLine.includes(',') ? '\t' : ',';
  const columns = headerLine
    .split(delimiter)
    .map((c) => c.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
    .slice(0, 40);
  const rowCount = Math.max(0, lines.length - 1);
  return {
    summary: `CSV/Tabular file (${rowCount} rows, ${columns.length} columns: ${columns.slice(0, 8).join(', ')}${columns.length > 8 ? '…' : ''})`,
    rowCount,
    columns
  };
}

export class AttachmentService {
  constructor(private readonly agentRepo: AgentRepository) {}

  public listForConversation(conversationId: string): AgentAttachment[] {
    return this.agentRepo.listAttachments(conversationId);
  }

  public remove(attachmentId: string, conversationId: string): boolean {
    return this.agentRepo.removeAttachment(attachmentId, conversationId);
  }

  public ingestPaths(conversationId: string, rawPaths: string[]): AttachmentIngestReport {
    const existing = this.agentRepo.listAttachments(conversationId);
    const added: AgentAttachment[] = [];
    const errors: Array<{ name: string; reason: string }> = [];

    for (const rawPath of rawPaths) {
      const display = sanitizeDisplayName(rawPath);
      try {
        if (!rawPath || typeof rawPath !== 'string' || rawPath.includes('\0')) {
          errors.push({ name: display, reason: 'Invalid file path.' });
          continue;
        }
        if (!fs.existsSync(rawPath)) {
          errors.push({ name: display, reason: 'File or folder no longer exists.' });
          continue;
        }
        const realPath = fs.realpathSync(rawPath);
        const stat = fs.statSync(realPath);

        if (stat.isDirectory()) {
          const folderAtt = this.ingestFolder(conversationId, realPath, existing.concat(added));
          if ('error' in folderAtt) {
            errors.push({ name: display, reason: folderAtt.error });
          } else {
            added.push(folderAtt);
          }
        } else if (stat.isFile()) {
          const fileAtt = this.ingestSingleFile(conversationId, realPath, stat.size, existing.concat(added));
          if ('error' in fileAtt) {
            errors.push({ name: display, reason: fileAtt.error });
          } else {
            added.push(fileAtt);
          }
        } else {
          errors.push({ name: display, reason: 'Unsupported filesystem entry type.' });
        }
      } catch (err) {
        errors.push({
          name: display,
          reason: err instanceof Error ? err.message : 'Unable to read attachment.'
        });
      }
    }

    return { added, errors };
  }

  public ingestBuffer(
    conversationId: string,
    params: { name: string; mimeType: string; dataBase64: string }
  ): AttachmentIngestReport {
    const cleanName = sanitizeDisplayName(params.name);
    const ext = path.extname(cleanName).toLowerCase();
    const existing = this.agentRepo.listAttachments(conversationId);
    let buf: Buffer;
    try {
      buf = Buffer.from(params.dataBase64, 'base64');
    } catch {
      return { added: [], errors: [{ name: cleanName, reason: 'Invalid base64 payload.' }] };
    }

    if (existing.some((a) => a.name === cleanName && a.sizeBytes === buf.length)) {
      return { added: [], errors: [{ name: cleanName, reason: 'Duplicate attachment already added.' }] };
    }

    if (IMAGE_EXTENSIONS.has(ext) || params.mimeType.startsWith('image/')) {
      if (buf.length > MAX_IMAGE_BYTES) {
        return { added: [], errors: [{ name: cleanName, reason: 'Image exceeds 10 MB limit.' }] };
      }
      if (!hasValidImageSignature(buf)) {
        return { added: [], errors: [{ name: cleanName, reason: 'Invalid or unsupported image file signature (SVG/HTML disallowed).' }] };
      }
      const mimeType = params.mimeType || getMimeType(ext || '.png');
      const att = this.agentRepo.addAttachment({
        conversationId,
        kind: 'image',
        name: cleanName,
        mimeType,
        sizeBytes: buf.length,
        fileCount: 1,
        summary: `Image (${mimeType}, ${Math.round(buf.length / 1024)} KB)`,
        extractedText: '',
        inlineDataB64: buf.toString('base64'),
        metadata: { extension: ext }
      });
      return { added: [att], errors: [] };
    }

    if (ext === '.pdf' || params.mimeType === 'application/pdf') {
      if (buf.length > MAX_PDF_BYTES) {
        return { added: [], errors: [{ name: cleanName, reason: 'PDF exceeds 15 MB limit.' }] };
      }
      if (!hasPdfSignature(buf)) {
        return { added: [], errors: [{ name: cleanName, reason: 'Invalid PDF file signature (missing %PDF- header).' }] };
      }
      const { text, pageCount } = extractPdfTextLocal(buf);
      const summary = text
        ? `PDF (${pageCount} page${pageCount === 1 ? '' : 's'}, ${text.length.toLocaleString()} chars extracted)`
        : `PDF (${pageCount} page${pageCount === 1 ? '' : 's'}, no extractable text — likely scanned/image-only)`;
      const att = this.agentRepo.addAttachment({
        conversationId,
        kind: 'file',
        name: cleanName,
        mimeType: 'application/pdf',
        sizeBytes: buf.length,
        fileCount: 1,
        summary,
        extractedText: text,
        metadata: { extension: '.pdf', pageCount, truncated: text.length >= MAX_STORED_TEXT_CHARS }
      });
      return { added: [att], errors: [] };
    }

    if (!TEXT_CODE_EXTENSIONS.has(ext) && looksBinary(buf)) {
      return { added: [], errors: [{ name: cleanName, reason: `Unsupported binary format (${ext || 'unknown'}).` }] };
    }
    if (buf.length > MAX_TEXT_BYTES) {
      return { added: [], errors: [{ name: cleanName, reason: 'Text/code file exceeds 2 MB limit.' }] };
    }

    const text = buf.toString('utf8').slice(0, MAX_STORED_TEXT_CHARS);
    const csvInfo = ext === '.csv' || ext === '.tsv' ? summarizeCsv(text) : null;
    const att = this.agentRepo.addAttachment({
      conversationId,
      kind: 'file',
      name: cleanName,
      mimeType: getMimeType(ext),
      sizeBytes: buf.length,
      fileCount: 1,
      summary: csvInfo ? csvInfo.summary : `Text/code file (${text.split('\n').length} lines)`,
      extractedText: text,
      metadata: {
        extension: ext,
        rowCount: csvInfo?.rowCount,
        columns: csvInfo?.columns,
        truncated: buf.length > MAX_STORED_TEXT_CHARS
      }
    });
    return { added: [att], errors: [] };
  }

  private ingestSingleFile(
    conversationId: string,
    realPath: string,
    sizeBytes: number,
    existing: AgentAttachment[]
  ): AgentAttachment | { error: string } {
    const name = sanitizeDisplayName(realPath);
    const ext = path.extname(name).toLowerCase();

    if (existing.some((a) => a.kind !== 'folder' && a.name === name && a.sizeBytes === sizeBytes)) {
      return { error: 'Duplicate attachment already added.' };
    }

    if (IMAGE_EXTENSIONS.has(ext)) {
      if (sizeBytes > MAX_IMAGE_BYTES) return { error: 'Image exceeds 10 MB limit.' };
      const buf = fs.readFileSync(realPath);
      if (!hasValidImageSignature(buf)) {
        return { error: 'Invalid or unsupported image file signature.' };
      }
      const mimeType = getMimeType(ext);
      return this.agentRepo.addAttachment({
        conversationId,
        kind: 'image',
        name,
        mimeType,
        sizeBytes,
        fileCount: 1,
        summary: `Image (${mimeType}, ${Math.max(1, Math.round(sizeBytes / 1024))} KB)`,
        extractedText: '',
        inlineDataB64: buf.toString('base64'),
        metadata: { extension: ext }
      });
    }

    if (ext === '.pdf') {
      if (sizeBytes > MAX_PDF_BYTES) return { error: 'PDF exceeds 15 MB limit.' };
      const buf = fs.readFileSync(realPath);
      if (!hasPdfSignature(buf)) {
        return { error: 'Invalid PDF file signature (missing %PDF- header).' };
      }
      const { text, pageCount } = extractPdfTextLocal(buf);
      const summary = text
        ? `PDF (${pageCount} page${pageCount === 1 ? '' : 's'}, ${text.length.toLocaleString()} chars extracted)`
        : `PDF (${pageCount} page${pageCount === 1 ? '' : 's'}, no extractable text — likely scanned/image-only)`;
      return this.agentRepo.addAttachment({
        conversationId,
        kind: 'file',
        name,
        mimeType: 'application/pdf',
        sizeBytes,
        fileCount: 1,
        summary,
        extractedText: text,
        metadata: { extension: ext, pageCount, truncated: text.length >= MAX_STORED_TEXT_CHARS }
      });
    }

    if (sizeBytes > MAX_TEXT_BYTES) {
      return { error: 'File exceeds 2 MB text limit.' };
    }
    const buf = fs.readFileSync(realPath);
    if (!TEXT_CODE_EXTENSIONS.has(ext) && looksBinary(buf)) {
      return { error: `Unsupported binary file format (${ext || 'unknown'}).` };
    }

    const text = buf.toString('utf8').slice(0, MAX_STORED_TEXT_CHARS);
    const csvInfo = ext === '.csv' || ext === '.tsv' ? summarizeCsv(text) : null;
    return this.agentRepo.addAttachment({
      conversationId,
      kind: 'file',
      name,
      mimeType: getMimeType(ext),
      sizeBytes,
      fileCount: 1,
      summary: csvInfo ? csvInfo.summary : `File (${text.split('\n').length} lines, ${Math.max(1, Math.round(sizeBytes / 1024))} KB)`,
      extractedText: text,
      metadata: {
        extension: ext,
        rowCount: csvInfo?.rowCount,
        columns: csvInfo?.columns,
        truncated: buf.length > MAX_STORED_TEXT_CHARS
      }
    });
  }

  private ingestFolder(
    conversationId: string,
    realRoot: string,
    existing: AgentAttachment[]
  ): AgentAttachment | { error: string } {
    const folderName = sanitizeDisplayName(realRoot);
    if (existing.some((a) => a.kind === 'folder' && a.name === folderName)) {
      return { error: 'Folder already attached to this conversation.' };
    }

    const visitedDirs = new Set<string>([realRoot]);
    const collectedFiles: Array<{ relativePath: string; sizeBytes: number; content: string }> = [];
    const excludedFound = new Set<string>();
    let skippedCount = 0;
    let totalBytes = 0;
    let totalTextChars = 0;
    let truncated = false;

    const walk = (dir: string) => {
      if (collectedFiles.length >= MAX_FOLDER_FILES || totalTextChars >= MAX_FOLDER_TEXT_CHARS) {
        truncated = true;
        return;
      }
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        skippedCount++;
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (collectedFiles.length >= MAX_FOLDER_FILES || totalTextChars >= MAX_FOLDER_TEXT_CHARS) {
          truncated = true;
          return;
        }
        if (entry.name.startsWith('.')) {
          if (DEFAULT_EXCLUDED_DIRS.has(entry.name)) excludedFound.add(entry.name);
          skippedCount++;
          continue;
        }
        if (DEFAULT_EXCLUDED_DIRS.has(entry.name)) {
          excludedFound.add(entry.name);
          skippedCount++;
          continue;
        }

        const fullPath = path.join(dir, entry.name);
        let entryReal: string;
        try {
          entryReal = fs.realpathSync(fullPath);
        } catch {
          skippedCount++;
          continue;
        }
        // Prevent symlink escape outside the selected folder root
        if (!entryReal.startsWith(realRoot + path.sep) && entryReal !== realRoot) {
          skippedCount++;
          continue;
        }

        let st: fs.Stats;
        try {
          st = fs.statSync(entryReal);
        } catch {
          skippedCount++;
          continue;
        }

        if (st.isDirectory()) {
          if (visitedDirs.has(entryReal)) continue;
          visitedDirs.add(entryReal);
          walk(entryReal);
        } else if (st.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (st.size > MAX_TEXT_BYTES) {
            skippedCount++;
            continue;
          }
          let buf: Buffer;
          try {
            buf = fs.readFileSync(entryReal);
          } catch {
            skippedCount++;
            continue;
          }
          if (!TEXT_CODE_EXTENSIONS.has(ext) && looksBinary(buf)) {
            skippedCount++;
            continue;
          }
          const relPath = path.relative(realRoot, fullPath).replace(/\\/g, '/');
          const remaining = MAX_FOLDER_TEXT_CHARS - totalTextChars;
          const text = buf.toString('utf8').slice(0, Math.min(40_000, remaining));
          collectedFiles.push({ relativePath: relPath, sizeBytes: st.size, content: text });
          totalBytes += st.size;
          totalTextChars += text.length;
        }
      }
    };

    walk(realRoot);

    if (collectedFiles.length === 0) {
      return { error: 'Selected folder contains no readable text or code files (excluded hidden/build/dependency directories).' };
    }

    const assembled = collectedFiles
      .map((f) => `--- FILE: ${f.relativePath} (${f.sizeBytes} bytes) ---\n${f.content}`)
      .join('\n\n');

    const excludedList = Array.from(excludedFound);
    const summary = `Folder "${folderName}": ${collectedFiles.length} file(s) indexed${
      skippedCount > 0 ? `, ${skippedCount} skipped` : ''
    }${truncated ? ' (capped)' : ''}`;

    return this.agentRepo.addAttachment({
      conversationId,
      kind: 'folder',
      name: folderName,
      mimeType: 'inode/directory',
      sizeBytes: totalBytes,
      fileCount: collectedFiles.length,
      summary,
      extractedText: assembled,
      metadata: {
        fileCount: collectedFiles.length,
        skippedCount,
        excludedDirs: excludedList,
        truncated,
        files: collectedFiles.map((f) => ({ relativePath: f.relativePath, sizeBytes: f.sizeBytes }))
      }
    });
  }

  /**
   * Retrieves the most relevant excerpts from conversation attachments for a given user prompt.
   */
  public static buildPromptAttachmentContext(
    attachments: AgentAttachment[],
    prompt: string,
    maxChars = 14_000
  ): string {
    if (attachments.length === 0) return '';
    const keywords = Array.from(
      new Set(
        prompt
          .toLowerCase()
          .split(/[^a-z0-9_]+/)
          .filter((w) => w.length >= 3)
      )
    );

    const sections: string[] = [];
    let used = 0;

    for (const att of attachments) {
      if (used >= maxChars) break;
      if (att.kind === 'image') {
        const line = `[IMAGE ATTACHMENT: ${att.name} | ${att.summary}]`;
        sections.push(line);
        used += line.length;
        continue;
      }

      if (!att.extractedText.trim()) {
        const line = `[FILE ATTACHMENT: ${att.name} | ${att.summary} | No extractable text available]`;
        sections.push(line);
        used += line.length;
        continue;
      }

      if (att.kind === 'folder') {
        const fileBlocks = att.extractedText.split(/\n\n(?=--- FILE: )/);
        const scored = fileBlocks
          .map((block, idx) => {
            const lower = block.toLowerCase();
            let score = 0;
            for (const kw of keywords) {
              if (lower.includes(kw)) score += 1;
            }
            return { block, idx, score };
          })
          .sort((a, b) => b.score - a.score || a.idx - b.idx);

        const header = `[FOLDER ATTACHMENT: ${att.name} | ${att.summary}]`;
        const picked: string[] = [header];
        let localBudget = Math.min(maxChars - used, 9000);
        localBudget -= header.length;

        for (const item of scored) {
          if (localBudget <= 200) break;
          const snippet = item.block.slice(0, Math.min(item.block.length, localBudget));
          picked.push(snippet);
          localBudget -= snippet.length;
        }
        const combined = picked.join('\n');
        sections.push(combined);
        used += combined.length;
      } else {
        const budget = Math.min(maxChars - used, 7000);
        const body = att.extractedText.slice(0, budget);
        const block = `[FILE ATTACHMENT: ${att.name} | ${att.summary}]\n${body}`;
        sections.push(block);
        used += block.length;
      }
    }

    return sections.join('\n\n');
  }
}

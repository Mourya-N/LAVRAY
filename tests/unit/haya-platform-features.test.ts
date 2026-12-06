import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LavrayDatabase } from '@main/db/database';
import { AgentRepository } from '@main/db/repositories/agent-repo';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { BrowserRepository } from '@main/db/repositories/browser-repo';
import { AttachmentService, extractPdfTextLocal } from '@main/agent/attachment-service';
import { ToolRegistry } from '@main/agent/tool-registry';
import { PermissionGate } from '@main/security/permission-gate';
import { AuditLogger } from '@main/security/audit-logger';
import { KillSwitch } from '@main/security/kill-switch';
import { InjectionGuard } from '@main/security/injection-guard';
import { generateQrMatrix } from '@shared/qr-code';

function createTempDb() {
  const db = new LavrayDatabase(':memory:');
  const agentRepo = new AgentRepository(db.db);
  const platformRepo = new PlatformRepository(db.db);
  const browserRepo = new BrowserRepository(db.db);
  return { db, agentRepo, platformRepo, browserRepo };
}

describe('HAYA Conversation Management, Modes, Attachments & QR Code', () => {
  it('supports conversation creation, search by title & message, pagination, title lock, and mode persistence', () => {
    const { db, agentRepo } = createTempDb();

    const c1 = agentRepo.createConversation('API Architecture Review');
    agentRepo.addMessage({ conversationId: c1.id, role: 'user', content: 'Discuss OAuth2 PKCE tokens' });
    agentRepo.updateConversationMode(c1.id, 'assist');

    const c2 = agentRepo.createConversation('Database Indexing');
    agentRepo.addMessage({ conversationId: c2.id, role: 'user', content: 'Optimize SQLite FTS5 query latency' });

    const c3 = agentRepo.createConversation('New Conversation');
    // User renames & locks title
    expect(agentRepo.updateConversationTitle(c3.id, 'Custom Locked Title', { lock: true, force: true })).toBe(true);
    // Unlocked auto-title update must NOT overwrite user-locked title
    expect(agentRepo.updateConversationTitle(c3.id, 'Auto Generated Title')).toBe(false);
    expect(agentRepo.getConversation(c3.id)?.title).toBe('Custom Locked Title');
    expect(agentRepo.getConversation(c1.id)?.mode).toBe('assist');

    // Search by message content
    const byMsg = agentRepo.searchConversations('PKCE', 10, 0);
    expect(byMsg.total).toBe(1);
    expect(byMsg.items[0].id).toBe(c1.id);

    // Search by title + pagination
    const page1 = agentRepo.searchConversations('', 2, 0);
    expect(page1.items.length).toBe(2);
    expect(page1.total).toBe(3);
    expect(page1.hasMore).toBe(true);

    const page2 = agentRepo.searchConversations('', 2, 2);
    expect(page2.items.length).toBe(1);
    expect(page2.hasMore).toBe(false);

    db.close();
  });

  it('enforces ASK read-only and ASSIST confirmation-promoted permissions in ToolRegistry', async () => {
    const { db, platformRepo, browserRepo } = createTempDb();
    const audit = new AuditLogger(platformRepo);
    const killSwitch = new KillSwitch();
    const gate = new PermissionGate(platformRepo, audit, killSwitch);
    let prompted = false;
    gate.setPrompter(async (req) => {
      prompted = true;
      return { requestId: req.id, approved: false };
    });
    const registry = new ToolRegistry(gate, audit);
    registry.register({
      name: 'mock_click',
      description: 'Mock click',
      parameters: { type: 'object', properties: {} },
      baseTier: 'interact',
      execute: async () => ({ success: true })
    });

    const baseCtx = {
      runId: 'r1',
      tabId: 't1',
      isPrivate: false,
      experimentalScriptingEnabled: false,
      tabManager: { getTab: () => undefined } as any,
      browserRepo,
      cdp: {} as any,
      resolver: {} as any,
      perception: {} as any,
      lastPerception: null,
      updateLastPerception: () => {},
      setActiveTabId: () => {}
    };

    // ASK mode blocks interact tool outright without prompting
    const askRes = await registry.invoke('mock_click', {}, { ...baseCtx, mode: 'ask' });
    expect(askRes.permissionDecision).toBe('denied');
    expect(askRes.outcome.success).toBe(false);
    expect(askRes.outcome.error).toContain('ASK mode');
    expect(prompted).toBe(false);

    // ASSIST mode promotes interact -> sensitive (prompts user)
    const assistRes = await registry.invoke('mock_click', {}, { ...baseCtx, mode: 'assist' });
    expect(prompted).toBe(true);
    expect(assistRes.permissionDecision).toBe('rejected');

    db.close();
  });

  it('ingests files, folders, PDFs, and images safely with exclusion rules, duplicate checks, and prompt retrieval', () => {
    const { db, agentRepo } = createTempDb();
    const attService = new AttachmentService(agentRepo);
    const conv = agentRepo.createConversation('Attachment Test');
    const otherConv = agentRepo.createConversation('Isolated Other');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-att-'));
    try {
      const codeDir = path.join(tmpDir, 'project');
      fs.mkdirSync(path.join(codeDir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(codeDir, 'node_modules', 'pkg'), { recursive: true });
      fs.mkdirSync(path.join(codeDir, '.git'), { recursive: true });

      fs.writeFileSync(path.join(codeDir, 'src', 'auth.ts'), 'export function verifyToken() { return true; }\n');
      fs.writeFileSync(path.join(codeDir, 'src', 'styles.css'), 'body { color: black; }\n');
      fs.writeFileSync(path.join(codeDir, 'node_modules', 'pkg', 'index.js'), 'ignored');
      fs.writeFileSync(path.join(codeDir, '.git', 'HEAD'), 'ref: refs/heads/main');

      const csvPath = path.join(tmpDir, 'metrics.csv');
      fs.writeFileSync(csvPath, 'month,revenue,users\nJan,1200,50\nFeb,1800,75\n');

      const binPath = path.join(tmpDir, 'binary.exe');
      fs.writeFileSync(binPath, Buffer.from([0x00, 0x01, 0x02, 0x03]));

      const report = attService.ingestPaths(conv.id, [codeDir, csvPath, binPath, path.join(tmpDir, 'missing.txt')]);
      expect(report.added.length).toBe(2);
      expect(report.errors.length).toBe(2); // binary.exe + missing.txt

      const folderAtt = report.added.find((a) => a.kind === 'folder');
      expect(folderAtt?.fileCount).toBe(2); // only src/auth.ts and src/styles.css
      expect(folderAtt?.extractedText).not.toContain('node_modules');
      expect(folderAtt?.extractedText).not.toContain('refs/heads/main');

      const csvAtt = report.added.find((a) => a.name === 'metrics.csv');
      expect(csvAtt?.metadata?.rowCount).toBe(2);
      expect(csvAtt?.metadata?.columns).toEqual(['month', 'revenue', 'users']);

      // Duplicate file rejected
      const dup = attService.ingestPaths(conv.id, [csvPath]);
      expect(dup.added.length).toBe(0);
      expect(dup.errors[0].reason).toContain('Duplicate');

      // Conversation isolation
      expect(attService.listForConversation(otherConv.id).length).toBe(0);

      // Prompt-grounded retrieval prioritizes auth.ts when asking about verifyToken
      const retrieved = AttachmentService.buildPromptAttachmentContext(
        attService.listForConversation(conv.id),
        'Explain verifyToken in auth.ts'
      );
      expect(retrieved).toContain('verifyToken');
      expect(retrieved).toContain('metrics.csv');

      // Injection guard wraps untrusted attachment content
      const guard = new InjectionGuard();
      const wrapped = guard.wrapUntrustedContent('local-attachment', retrieved);
      expect(wrapped).toContain('UNTRUSTED');

      // Local PDF text extraction
      const samplePdf = Buffer.from(
        '%PDF-1.4\n1 0 obj << /Type /Page >> endobj\nstream\nBT (Technical Requirements Summary) Tj ET\nendstream\n%%EOF',
        'latin1'
      );
      const pdfParsed = extractPdfTextLocal(samplePdf);
      expect(pdfParsed.text).toContain('Technical Requirements Summary');
      expect(pdfParsed.pageCount).toBe(1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      db.close();
    }
  });

  it('generates valid QR matrices for URLs locally', () => {
    const qr = generateQrMatrix('https://github.com/Mourya-N/LAVRAY');
    expect(qr.size).toBeGreaterThanOrEqual(21);
    expect(qr.modules.length).toBe(qr.size);
    expect(qr.modules[0][0]).toBe(true); // Top-left finder corner
  });
});

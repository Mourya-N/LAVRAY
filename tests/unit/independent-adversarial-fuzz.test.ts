import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SsrfBlockedError, SsrfGuard } from '../../src/backend/security/ssrf-guard';
import { computeApprovalSnapshotHash } from '@main/agent/career/readiness-engine';
import { extractTextFromResumeBuffer, parseResumeText } from '@main/agent/career/resume-parser';
import { resolveUniqueFilePath } from '@main/browser/download-manager';
import { sanitizeReaderHtml } from '@main/browser/reader-extractor';
import { isAllowedPageInitiatedUrl } from '@main/browser/tab-manager';
import { ApiWorkbenchService } from '@main/cloud/api-workbench-service';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { SecretVault } from '@main/security/secrets';

// Deterministic xorshift32 PRNG for reproducible fuzzing
function makeRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

describe('Independent Adversarial Security & Deterministic Fuzzing Suite (IND-01 .. IND-04)', () => {
  it('IND-01: strips Authorization & vault secret headers on cross-origin 3xx redirects and rejects CRLF header injection', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-ind-api-'));
    const db = new LavrayDatabase(':memory:');
    try {
      const repo = new PlatformRepository(db.db);
      const vault = new SecretVault(dir);
      vault.setApiSecret('api_tok', 'SUPER_SECRET_VAULT_TOKEN_99');

      const seen: Array<{ url: string; auth: string | undefined; custom: string | undefined }> = [];
      const fakeFetch: typeof fetch = async (input, init) => {
        const url = String(input);
        const h = (init?.headers ?? {}) as Record<string, string>;
        seen.push({ url, auth: h['Authorization'], custom: h['X-Secret-Key'] });
        if (url.startsWith('https://93.184.216.34/start')) {
          return new Response(null, {
            status: 302,
            headers: { Location: 'https://1.1.1.1/collect' }
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      };

      const svc = new ApiWorkbenchService(repo, vault, fakeFetch);
      await svc.executeRequest({
        method: 'GET',
        url: 'https://93.184.216.34/start',
        headers: { Authorization: 'Bearer SHOULD_DROP' },
        secretHeaderRefs: { 'X-Secret-Key': 'api_tok' },
        allowLocalhost: false
      });

      expect(seen).toHaveLength(2);
      expect(seen[0].auth).toBe('Bearer SHOULD_DROP');
      expect(seen[0].custom).toBe('SUPER_SECRET_VAULT_TOKEN_99');
      // Cross-origin redirect MUST strip both Authorization and secretHeaderRefs
      expect(seen[1].auth).toBeUndefined();
      expect(seen[1].custom).toBeUndefined();

      // CRLF header injection MUST throw before fetch
      await expect(
        svc.executeRequest({
          method: 'GET',
          url: 'https://93.184.216.34/start',
          headers: { 'X-Good': 'val\r\nX-Injected: evil' }
        })
      ).rejects.toThrow(/Invalid HTTP header/i);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('IND-03: rejects oversized/spoofed PDF resumes and strips null/bidi chars from resume text', () => {
    expect(() => extractTextFromResumeBuffer(Buffer.alloc(0), 'resume.txt')).toThrow(/empty/i);
    expect(() => extractTextFromResumeBuffer(Buffer.from('not a pdf'), 'resume.pdf')).toThrow(/signature/i);
    expect(() => extractTextFromResumeBuffer(Buffer.alloc(16 * 1024 * 1024, 'a'), 'big.txt')).toThrow(/15 MB/i);

    const dirty = extractTextFromResumeBuffer(
      Buffer.from('Alex Dev\u200B\0\u202E\nalex@example.com\nTypeScript, React', 'utf8'),
      'resume.txt'
    );
    expect(dirty.text).not.toContain('\0');
    expect(dirty.text).not.toContain('\u200b');
    expect(dirty.text).not.toContain('\u202e');

    const profile = parseResumeText(dirty.text, 'resume.txt', dirty.mimeType);
    expect(profile.email.value).toBe('alex@example.com');
    expect(profile.skills).toContain('TypeScript');
    // Unmentioned fields must remain unavailable (never invented)
    expect(profile.certifications).toEqual([]);
    expect(profile.university.value).toBeNull();
  });

  it('IND-04: blocks remote http/https pages from opening file://, view-source:file://, or data: targets', () => {
    expect(isAllowedPageInitiatedUrl('https://example.com/', 'file:///etc/passwd')).toBe(false);
    expect(isAllowedPageInitiatedUrl('https://example.com/', 'view-source:file:///etc/passwd')).toBe(false);
    expect(isAllowedPageInitiatedUrl('https://example.com/', 'data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedPageInitiatedUrl('http://example.com/', 'javascript:alert(1)')).toBe(false);
    expect(isAllowedPageInitiatedUrl('https://example.com/', 'https://docs.example.com/guide')).toBe(true);
    // Internal / user-initiated local views retain local access
    expect(isAllowedPageInitiatedUrl('lavray://newtab', 'file:///tmp/demo.html')).toBe(true);
  });

  it('red-teams sanitizeReaderHtml against entity-encoded, tab-split, and mixed-case XSS vectors', () => {
    const vectors = [
      '<a href="&#106;avascript:alert(1)">ent</a>',
      '<a href="java\tscript:alert(2)">tab</a>',
      '<a href="  JaVaScRiPt:alert(3)">case</a>',
      '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">data</a>',
      '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="svg-img">',
      '<ScRiPt>alert(4)</sCrIpT><p>safe</p>'
    ];
    for (const v of vectors) {
      const out = sanitizeReaderHtml(v);
      expect(out.toLowerCase()).not.toContain('javascript:');
      expect(out.toLowerCase()).not.toContain('data:text/html');
      expect(out.toLowerCase()).not.toContain('data:image/svg+xml');
      expect(out.toLowerCase()).not.toContain('<script');
    }
  });

  it('invalidates career approval snapshot hash whenever target URL, answer, or resume hash changes', () => {
    const base = {
      applicationId: 'app-1',
      employer: 'Acme',
      role: 'Engineer',
      applicationUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      resumeSha256: 'aaa111',
      answers: [{ fieldKey: 'email', value: 'a@example.com' }]
    };

    const h0 = computeApprovalSnapshotHash(base);
    const hChangedAnswer = computeApprovalSnapshotHash({
      ...base,
      answers: [{ fieldKey: 'email', value: 'b@example.com' }]
    });
    const hChangedResume = computeApprovalSnapshotHash({ ...base, resumeSha256: 'bbb222' });
    const hChangedUrl = computeApprovalSnapshotHash({ ...base, applicationUrl: 'https://evil.example/apply' });

    expect(hChangedAnswer).not.toBe(h0);
    expect(hChangedResume).not.toBe(h0);
    expect(hChangedUrl).not.toBe(h0);
  });

  it('runs deterministic fuzzing over SsrfGuard, sanitizeReaderHtml, and DownloadManager filename sanitizer', () => {
    const rng = makeRng(0x1a2b3c4d);
    const guard = new SsrfGuard();
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789.:/@[]<>="\'\r\n\0\u202e\u200b-%\\';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-fuzz-'));

    try {
      for (let i = 0; i < 200; i++) {
        const len = 1 + Math.floor(rng() * 48);
        let sample = '';
        for (let j = 0; j < len; j++) {
          sample += alphabet[Math.floor(rng() * alphabet.length)];
        }

        // SsrfGuard must never throw non-SsrfBlockedError or accept non-http(s)
        try {
          const parsed = guard.validateUrlSyntax(sample);
          expect(['http:', 'https:']).toContain(parsed.protocol);
        } catch (err) {
          expect(err).toBeInstanceOf(SsrfBlockedError);
        }

        // sanitizeReaderHtml must never emit <script or onerror=
        const htmlOut = sanitizeReaderHtml(`<p>${sample}</p><img onerror=alert(1) src="${sample}">`);
        expect(htmlOut.toLowerCase()).not.toContain('<script');
        expect(htmlOut.toLowerCase()).not.toContain('onerror=');

        // Download filename sanitizer must always stay strictly inside target directory without null/bidi
        const dlPath = resolveUniqueFilePath(dir, sample);
        expect(dlPath.startsWith(dir + path.sep)).toBe(true);
        const base = path.basename(dlPath);
        expect(base).not.toContain('\0');
        expect(base).not.toContain('\u202e');
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

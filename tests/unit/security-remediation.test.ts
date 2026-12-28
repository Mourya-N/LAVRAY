import { describe, expect, it } from 'vitest';
import { extractReadableArticle, MAX_READER_HTML_BYTES } from '@main/browser/reader-extractor';
import { MAX_RESEARCH_HTML_BYTES, ResearchExtractorService } from '../../src/backend/modules/research/research-extractor';
import { computeNextRunAt } from '@main/scheduler/job-scheduler';

describe('Security Remediation — HTML Parser Bounds & cron-parser@5 Compatibility', () => {
  it('bounds extractReadableArticle against empty, malformed, and oversized HTML', () => {
    expect(extractReadableArticle('', 'https://example.com')).toBeNull();
    expect(extractReadableArticle('   \n  ', 'https://example.com')).toBeNull();

    const oversized = `<p>${'a'.repeat(MAX_READER_HTML_BYTES + 10)}</p>`;
    expect(extractReadableArticle(oversized, 'https://example.com')).toBeNull();

    const deeplyNested = `${'<div>'.repeat(250)}boom${'</div>'.repeat(250)}`;
    expect(extractReadableArticle(deeplyNested, 'https://example.com')).toBeNull();

    const malformed = '<html><body><article><h1>Hi<div><p>unclosed';
    expect(() => extractReadableArticle(malformed, 'https://example.com')).not.toThrow();

    const longBody = 'This is a valid readable paragraph with plenty of meaningful content for extraction. '.repeat(8);
    const article = extractReadableArticle(`<html><head><title>Hello</title></head><body><article><h1>Hello</h1><p>${longBody}</p></article></body></html>`, 'https://example.com/post');
    expect(article).not.toBeNull();
    expect(article?.title).toContain('Hello');
    expect(article!.textContent.length).toBeGreaterThan(100);
  });

  it('bounds ResearchExtractorService.extractFromHtml against empty, malformed, and oversized HTML', () => {
    const svc = new ResearchExtractorService({} as any);

    const empty = svc.extractFromHtml('https://example.com', '   ');
    expect(empty.textContent).toBe('');
    expect(empty.byteLength).toBe(0);

    const oversized = `<div>${'x'.repeat(MAX_RESEARCH_HTML_BYTES + 10)}</div>`;
    expect(() => svc.extractFromHtml('https://example.com', oversized)).toThrow(/maximum allowed size/i);

    const deeplyNested = `${'<div>'.repeat(250)}boom${'</div>'.repeat(250)}`;
    expect(() => svc.extractFromHtml('https://example.com', deeplyNested)).toThrow(/nesting or tag-count/i);

    const unicodeOversized = `<p>${'🚀'.repeat(600_000)}</p>`; // > 2.4 MB UTF-8 despite < 1.3M JS code units
    expect(() => svc.extractFromHtml('https://example.com', unicodeOversized)).toThrow(/maximum allowed size/i);

    const malformed = '<html><h1>Broken<div><p>text without closing';
    const doc = svc.extractFromHtml('https://example.com', malformed);
    expect(doc.headings[0]).toContain('Broken');

    const ok = svc.extractFromHtml(
      'https://example.com/guide',
      '<html><head><title>Guide</title><meta name="description" content="Short desc"/></head><body><article><h1>Guide</h1><p>Structured content here for research extraction.</p></article></body></html>'
    );
    expect(ok.title).toContain('Guide');
    expect(ok.textContent).toContain('Structured content');
  });

  it('preserves scheduler cron-parser@5.12.0 behavior across triggers, timezones, and invalid expressions', () => {
    const baseMs = Date.parse('2026-12-27T10:00:00.000Z');

    const dailyUtc = computeNextRunAt('daily', null, null, 'UTC', baseMs);
    expect(dailyUtc).toBeTypeOf('number');
    expect(dailyUtc!).toBeGreaterThan(baseMs);

    const weeklyKolkata = computeNextRunAt('weekly', null, null, 'Asia/Kolkata', baseMs);
    expect(weeklyKolkata).toBeTypeOf('number');
    expect(weeklyKolkata!).toBeGreaterThan(baseMs);

    const custom = computeNextRunAt('cron', '*/15 * * * *', null, 'UTC', baseMs);
    expect(custom).toBe(baseMs + 15 * 60 * 1000);

    expect(computeNextRunAt('cron', 'not-a-cron-expr', null, 'UTC', baseMs)).toBeNull();
    expect(computeNextRunAt('once', null, baseMs + 60_000, 'UTC', baseMs)).toBe(baseMs + 60_000);
    expect(computeNextRunAt('once', null, baseMs - 60_000, 'UTC', baseMs)).toBeNull();
    expect(computeNextRunAt('event', null, null, 'UTC', baseMs)).toBeNull();
  });

  it('preserves htmlparser2@12 + domutils@4 compatibility across Unicode, SVG, tag-flood, and adversarial DOM inputs', () => {
    const svc = new ResearchExtractorService({} as any);

    const tagFlood = `<div>${'<p>x</p>'.repeat(50_005)}</div>`;
    expect(extractReadableArticle(tagFlood, 'https://example.com')).toBeNull();
    expect(() => svc.extractFromHtml('https://example.com', tagFlood)).toThrow(/nesting or tag-count/i);

    const unicodeHtml =
      '<!doctype html><html><head><title>Research &amp; Unicode &#x1F680;</title></head>' +
      '<body><article><h1>नमस्ते 日本語 العربية</h1>' +
      '<p>Astral symbol 𝕳𝖊𝖑𝖑𝖔 and entity &lt;safe&gt; with plenty of readable text for extraction. '.repeat(6) +
      '</p><svg onload="alert(1)"><circle r="5"/></svg>' +
      '<script>window.evil=true;</script>' +
      '<template><p>hidden template</p></template>' +
      '<a href="javascript:alert(1)">bad</a><a href="https://example.org/ok">good</a>' +
      '</article></body></html>';

    const extracted = svc.extractFromHtml('https://example.com/u', unicodeHtml);
    expect(extracted.title).toContain('Research & Unicode 🚀');
    expect(extracted.headings[0]).toContain('नमस्ते');
    expect(extracted.headings[0]).toContain('日本語');
    expect(extracted.textContent).toContain('𝕳𝖊𝖑𝖑𝖔');
    expect(extracted.textContent).toContain('<safe>');

    const readable = extractReadableArticle(unicodeHtml, 'https://example.com/u');
    expect(readable).not.toBeNull();
    expect(readable!.title).toContain('Research & Unicode');
    expect(readable!.contentHtml).not.toMatch(/<script|<svg|onload=|javascript:/i);
    expect(readable!.contentHtml).toContain('https://example.org/ok');
  });
});

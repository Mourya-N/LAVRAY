import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import type { ReaderArticle } from '@shared/types';

export const MAX_READER_HTML_BYTES = 2_000_000;
const MAX_CONTENT_HTML_CHARS = 500_000;
const MAX_TEXT_CONTENT_CHARS = 100_000;

export function extractReadableArticle(html: string, url: string): ReaderArticle | null {
  if (typeof html !== 'string' || !html.trim()) return null;
  if (Buffer.byteLength(html, 'utf8') > MAX_READER_HTML_BYTES) return null;
  try {
    const { document } = parseHTML(html);
    // Ensure base URL for relative links inside Readability
    if (!document.querySelector('base')) {
      const base = document.createElement('base');
      base.setAttribute('href', url);
      document.head?.appendChild(base);
    }

    const reader = new Readability(document as unknown as Document, {
      charThreshold: 120
    });
    const parsed = reader.parse();
    if (!parsed) return null;

    const textContent = (parsed.textContent || '').slice(0, MAX_TEXT_CONTENT_CHARS);
    return {
      url,
      title: parsed.title || 'Untitled Article',
      byline: parsed.byline ?? null,
      publishedTime: parsed.publishedTime ?? null,
      siteName: parsed.siteName ?? null,
      excerpt: parsed.excerpt ?? null,
      contentHtml: (parsed.content || '').slice(0, MAX_CONTENT_HTML_CHARS),
      textContent,
      length: Math.min(parsed.length || textContent.length, MAX_TEXT_CONTENT_CHARS)
    };
  } catch {
    return null;
  }
}

import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import type { ReaderArticle } from '@shared/types';

export const MAX_READER_HTML_BYTES = 2_000_000;
export const MAX_HTML_NESTING_DEPTH = 128;
export const MAX_HTML_TAG_COUNT = 50_000;
const MAX_CONTENT_HTML_CHARS = 500_000;
const MAX_TEXT_CONTENT_CHARS = 100_000;

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

/**
 * Linear O(n) pre-parse guard against extreme tag counts and deeply nested DOM bombs
 * (mitigates quadratic CPU / stack-overflow DoS in downstream HTML parsers).
 */
export function isSafeHtmlStructure(html: string, maxTags = MAX_HTML_TAG_COUNT, maxDepth = MAX_HTML_NESTING_DEPTH): boolean {
  let tags = 0;
  let depth = 0;
  const len = html.length;
  for (let i = 0; i < len; i++) {
    if (html.charCodeAt(i) !== 60 /* '<' */) continue;
    const next = html.charCodeAt(i + 1);
    if (next === 33 /* '!' */ || next === 63 /* '?' */) continue;
    const isClose = next === 47; /* '/' */
    let j = isClose ? i + 2 : i + 1;
    let name = '';
    while (j < len && name.length < 16) {
      const ch = html.charCodeAt(j);
      if ((ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || (ch >= 48 && ch <= 57)) {
        name += html[j];
        j++;
      } else {
        break;
      }
    }
    if (!name) continue;
    tags++;
    if (tags > maxTags) return false;
    const lower = name.toLowerCase();
    if (isClose) {
      if (depth > 0) depth--;
    } else if (!VOID_TAGS.has(lower)) {
      depth++;
      if (depth > maxDepth) return false;
    }
  }
  return true;
}

export function extractReadableArticle(html: string, url: string): ReaderArticle | null {
  if (typeof html !== 'string' || !html.trim()) return null;
  if (Buffer.byteLength(html, 'utf8') > MAX_READER_HTML_BYTES) return null;
  if (!isSafeHtmlStructure(html)) return null;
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

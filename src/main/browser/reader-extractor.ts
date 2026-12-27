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

const ALLOWED_READER_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote',
  'pre', 'code', 'em', 'strong', 'b', 'i', 'u', 's', 'del', 'ins', 'mark',
  'small', 'sub', 'sup', 'br', 'hr', 'figure', 'figcaption', 'img', 'a',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
  'div', 'span', 'article', 'section', 'header', 'footer', 'aside', 'main',
  'dl', 'dt', 'dd', 'abbr', 'cite', 'q', 'time', 'details', 'summary'
]);

const DROP_WITH_SUBTREE_TAGS = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'svg', 'math', 'form', 'input', 'button', 'select', 'textarea', 'link', 'meta',
  'base', 'template', 'noscript'
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'title', 'rel']),
  img: new Set(['src', 'alt', 'title', 'width', 'height']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  ol: new Set(['start']),
  time: new Set(['datetime']),
  '*': new Set(['lang', 'dir'])
};

function isSafeReaderHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function isSafeReaderImgSrc(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Strict DOM-allowlist sanitizer for Readability HTML before rendering inside the privileged
 * Electron renderer (`dangerouslySetInnerHTML`). Removes active elements, event handlers,
 * unsafe URI schemes, and SVG/MathML smuggling vectors.
 */
export function sanitizeReaderHtml(rawHtml: string): string {
  if (!rawHtml || !rawHtml.trim()) return '';
  if (!isSafeHtmlStructure(rawHtml)) return '';
  const { document } = parseHTML(`<!doctype html><html><body>${rawHtml}</body></html>`);
  const body = document.body;
  if (!body) return '';

  const walk = (node: Node): void => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === 8 /* COMMENT_NODE */) {
        child.parentNode?.removeChild(child);
        continue;
      }
      if (child.nodeType !== 1 /* ELEMENT_NODE */) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (DROP_WITH_SUBTREE_TAGS.has(tag)) {
        el.parentNode?.removeChild(el);
        continue;
      }

      if (!ALLOWED_READER_TAGS.has(tag)) {
        walk(el);
        while (el.firstChild) {
          el.parentNode?.insertBefore(el.firstChild, el);
        }
        el.parentNode?.removeChild(el);
        continue;
      }

      const tagAllow = ALLOWED_ATTRS[tag];
      const globalAllow = ALLOWED_ATTRS['*'];
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || (!tagAllow?.has(name) && !globalAllow?.has(name))) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (tag === 'a' && name === 'href' && !isSafeReaderHref(attr.value)) {
          el.removeAttribute(attr.name);
        } else if (tag === 'img' && name === 'src' && !isSafeReaderImgSrc(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }

      if (tag === 'a' && el.hasAttribute('href')) {
        el.setAttribute('rel', 'noopener noreferrer');
      }

      walk(el);
    }
  };

  walk(body);
  return body.innerHTML;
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
    const safeHtml = sanitizeReaderHtml((parsed.content || '').slice(0, MAX_CONTENT_HTML_CHARS));
    return {
      url,
      title: parsed.title || 'Untitled Article',
      byline: parsed.byline ?? null,
      publishedTime: parsed.publishedTime ?? null,
      siteName: parsed.siteName ?? null,
      excerpt: parsed.excerpt ?? null,
      contentHtml: safeHtml,
      textContent,
      length: Math.min(parsed.length || textContent.length, MAX_TEXT_CONTENT_CHARS)
    };
  } catch {
    return null;
  }
}

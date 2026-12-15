import fs from 'node:fs';
import path from 'node:path';

const SOURCES = [
  { id: 'SRC-01', domain: 'databases', url: 'https://sqlite.org/fts5.html' },
  { id: 'SRC-02', domain: 'databases', url: 'https://sqlite.org/wal.html' },
  { id: 'SRC-03', domain: 'databases', url: 'https://sqlite.org/stricttables.html' },
  { id: 'SRC-04', domain: 'http_networking', url: 'https://www.rfc-editor.org/rfc/rfc9110.txt' },
  { id: 'SRC-05', domain: 'http_networking', url: 'https://www.rfc-editor.org/rfc/rfc9114.txt' },
  { id: 'SRC-06', domain: 'security', url: 'https://www.wireguard.com/protocol/' },
  { id: 'SRC-07', domain: 'security', url: 'https://www.rfc-editor.org/rfc/rfc8446.txt' },
  { id: 'SRC-08', domain: 'software_engineering', url: 'https://vitest.dev/guide/' },
  { id: 'SRC-09', domain: 'software_engineering', url: 'https://nodejs.org/en/about' },
  { id: 'SRC-10', domain: 'software_engineering', url: 'https://www.typescriptlang.org/docs/' },
  { id: 'SRC-11', domain: 'software_engineering', url: 'https://react.dev/learn' },
  { id: 'SRC-12', domain: 'software_engineering', url: 'https://www.rust-lang.org/' },
  { id: 'SRC-13', domain: 'software_engineering', url: 'https://go.dev/doc/' },
  { id: 'SRC-14', domain: 'operating_systems', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/Apple_silicon' },
  { id: 'SRC-15', domain: 'ai_ml', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/Transformer_(deep_learning_architecture)' },
  { id: 'SRC-16', domain: 'science', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/CRISPR' },
  { id: 'SRC-17', domain: 'history', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/ARPANET' },
  { id: 'SRC-18', domain: 'economics', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/Consumer_price_index' },
  { id: 'SRC-19', domain: 'mathematics', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/Bayes%27_theorem' },
  { id: 'SRC-20', domain: 'health', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/MRNA_vaccine' },
  { id: 'SRC-21', domain: 'public_policy', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/General_Data_Protection_Regulation' },
  { id: 'SRC-22', domain: 'web_standards', url: 'https://www.w3.org/TR/CSP3/' }
];

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function main() {
  const retrievedAt = new Date().toISOString();
  const out = [];
  for (const s of SOURCES) {
    try {
      const res = await fetch(s.url, {
        headers: { 'User-Agent': 'LAVRAY-Research-Eval/1.0' },
        signal: AbortSignal.timeout(10_000)
      });
      const lastModified = res.headers.get('last-modified') || null;
      const raw = await res.text();
      let text = '';
      if (s.url.includes('/api/rest_v1/page/summary/')) {
        const j = JSON.parse(raw);
        text = `${j.title || ''}: ${j.extract || ''}`.trim();
      } else if (s.url.endsWith('.txt')) {
        text = raw.replace(/\s+/g, ' ').trim();
      } else {
        text = stripHtml(raw);
      }
      out.push({
        id: s.id,
        domain: s.domain,
        url: s.url,
        status: res.status,
        retrievedAt,
        lastModified,
        excerpt: text.slice(0, 1600)
      });
    } catch (err) {
      out.push({ id: s.id, domain: s.domain, url: s.url, status: 0, retrievedAt, lastModified: null, error: err.message, excerpt: '' });
    }
  }
  const dest = path.join(process.cwd(), 'training/haya-agent/haya-phase10-live-sources.json');
  fs.writeFileSync(dest, JSON.stringify({ retrievedAt, total: out.length, succeeded: out.filter((x) => x.status === 200).length, sources: out }, null, 2) + '\n');
  console.log(out.map((x) => ({ id: x.id, status: x.status, len: x.excerpt.length })));
}

main().catch((err) => { console.error(err); process.exit(1); });

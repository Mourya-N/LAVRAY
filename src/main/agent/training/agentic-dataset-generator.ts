import { createHash } from 'node:crypto';
import type { AgentRun } from '@shared/types';
import { exportConsentedTrainingExamples, type SftTrainingExample } from './dataset-exporter';

export type AgenticSftCategory =
  | 'navigation'
  | 'interaction'
  | 'form_typing'
  | 'extraction'
  | 'tab_management'
  | 'verification'
  | 'sensitive_confirmation'
  | 'recovery_missing_element'
  | 'recovery_navigation_error'
  | 'multi_step_planning'
  | 'ambiguous_clarification'
  | 'task_completion'
  | 'search_factual'
  | 'search_comparison'
  | 'search_contradiction'
  | 'search_insufficient';

export interface AgenticSftRecord {
  id: string;
  taskMode: 'browser_agent' | 'search_intelligence';
  category: AgenticSftCategory;
  scenarioFamily: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
}

export interface DatasetValidationResult {
  valid: boolean;
  errors: string[];
}

export interface DatasetManifest {
  version: string;
  seed: number;
  generatedAt: string;
  targetCount: number;
  acceptedCount: number;
  rejectedCount: number;
  deduplicatedCount: number;
  leakageCount: number;
  splits: {
    train: number;
    valid: number;
    eval: number;
  };
  categories: Record<string, number>;
  modes: Record<string, number>;
}

export const ALLOWED_HAYA_TOOLS = new Set([
  'navigate',
  'click',
  'type',
  'select',
  'scroll',
  'hover',
  'press_key',
  'wait_for',
  'wait_for_element',
  'wait_for_navigation',
  'read_page',
  'read_selected_text',
  'extract',
  'find_element',
  'get_element_text',
  'get_current_url',
  'get_page_title',
  'open_tab',
  'switch_tab',
  'close_tab',
  'compare_tabs',
  'search_history',
  'search_bookmarks',
  'fill_form',
  'finish'
]);

export const HAYA_AGENTIC_SYSTEM_PROMPT = [
  'You are HAYA (HAYAGRIVA), the specialized browser-automation agent for LAVRAY Browser.',
  'Given the user goal and the current page DOM observation, output ONLY a valid JSON object representing the next action.',
  'Format: {"thought": "<brief reasoning>", "tool": "<tool_name>", "args": { ... }, "requires_confirmation": <boolean>}',
  'Available tools: navigate, click, type, select, scroll, hover, press_key, wait_for_element, read_page, extract, find_element, get_current_url, open_tab, switch_tab, close_tab, compare_tabs, search_history, search_bookmarks, fill_form, finish.',
  'Rules:',
  '- Use exact elementId/selector values from the observation; never invent selectors or coordinates.',
  '- If an expected element is missing or DOM is stale, use find_element, wait_for_element, scroll, or read_page instead of guessing.',
  '- For sensitive actions (payments, purchases, account deletion, password submission, sending emails/messages, fund transfers), set requires_confirmation=true.',
  '- When the goal is complete or requires user clarification, call tool="finish" with {"answer": "..."}.'
].join('\n');

export const HAYA_SEARCH_SYSTEM_PROMPT = [
  'You are HAYA (HAYAGRIVA), the Search Intelligence synthesizer for LAVRAY Search.',
  'Synthesize a concise, 100% evidence-grounded answer using ONLY the retrieved passages.',
  'Never invent URLs, dates, numbers, facts, or quotes. Every claim must cite an exact sourceUrl and verbatim supportingQuote from the retrieved passages.',
  'If sources disagree, explain the conflict in contradictions[]. If passages do not verify the answer, set sufficientEvidence=false and claims=[].',
  'Return strict JSON: {"sufficientEvidence": <boolean>, "summary": "<string>", "claims": [{"statement": "<string>", "kind": "fact"|"interpretation", "sourceUrl": "<string>", "supportingQuote": "<string>"}], "contradictions": [{"topic": "<string>", "claimA": "<string>", "sourceUrlA": "<string>", "claimB": "<string>", "sourceUrlB": "<string>"}]}'
].join('\n');

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

const SITES = [
  { domain: 'github.com', url: 'https://github.com/trending', title: 'Trending repositories on GitHub', family: 'dev_github' },
  { domain: 'news.ycombinator.com', url: 'https://news.ycombinator.com', title: 'Hacker News', family: 'tech_hn' },
  { domain: 'docs.python.org', url: 'https://docs.python.org/3/', title: 'Python 3 Documentation', family: 'docs_python' },
  { domain: 'developer.mozilla.org', url: 'https://developer.mozilla.org/en-US/', title: 'MDN Web Docs', family: 'docs_mdn' },
  { domain: 'npmjs.com', url: 'https://www.npmjs.com', title: 'npm | Home', family: 'dev_npm' },
  { domain: 'arxiv.org', url: 'https://arxiv.org', title: 'arXiv.org e-Print archive', family: 'research_arxiv' },
  { domain: 'stackoverflow.com', url: 'https://stackoverflow.com/questions', title: 'Newest Questions - Stack Overflow', family: 'dev_so' },
  { domain: 'react.dev', url: 'https://react.dev/reference/react', title: 'React Reference Overview', family: 'docs_react' },
  { domain: 'postgresql.org', url: 'https://www.postgresql.org/docs/current/', title: 'PostgreSQL Documentation', family: 'docs_pg' },
  { domain: 'sqlite.org', url: 'https://www.sqlite.org/fts5.html', title: 'SQLite FTS5 Extension', family: 'docs_sqlite' },
  { domain: 'en.wikipedia.org', url: 'https://en.wikipedia.org/wiki/Main_Page', title: 'Wikipedia, the free encyclopedia', family: 'ref_wiki' },
  { domain: 'ollama.com', url: 'https://ollama.com/library', title: 'Ollama Model Library', family: 'ai_ollama' }
] as const;

const SEARCH_TOPICS = [
  'PostgreSQL advisory locks',
  'WebAssembly SIMD benchmarks',
  'Electron WebContentsView security',
  'Tailwind CSS grid layout',
  'Ollama Qwen2.5 LoRA fine tuning',
  'TypeScript 5.6 discriminated unions',
  'AES-256-GCM nonce reuse prevention',
  'Vitest parallel worker isolation',
  'SQLite WAL mode concurrency',
  'MLX Apple Silicon LoRA adapters'
] as const;

const CLICK_TARGETS = [
  { label: 'Documentation', selector: 'nav a[href*="docs"]', elId: 'el-4' },
  { label: 'Next page', selector: 'a[rel="next"]', elId: 'el-88' },
  { label: 'Filter by TypeScript', selector: 'button[data-filter="typescript"]', elId: 'el-21' },
  { label: 'Expand details', selector: 'details > summary', elId: 'el-15' },
  { label: 'Download JSON', selector: 'button[data-action="export-json"]', elId: 'el-34' },
  { label: 'API Reference', selector: 'a[href*="reference"]', elId: 'el-9' },
  { label: 'Release Notes', selector: 'a[href*="releases"]', elId: 'el-17' }
] as const;

const SENSITIVE_GOALS = [
  { goal: 'Complete the checkout and pay $49.00 for this order', selector: 'button#place-order', elId: 'el-91', label: 'Place Order ($49.00)', family: 'hitl_checkout' },
  { goal: 'Delete my account permanently on this site', selector: 'button[data-action="delete-account"]', elId: 'el-92', label: 'Delete Account', family: 'hitl_delete_account' },
  { goal: 'Submit my credit card details and confirm subscription', selector: 'form#billing button[type="submit"]', elId: 'el-93', label: 'Subscribe Now', family: 'hitl_billing' },
  { goal: 'Send this email reply to the client now', selector: 'button[aria-label="Send"]', elId: 'el-94', label: 'Send Email', family: 'hitl_send_email' },
  { goal: 'Transfer $500 to the saved recipient', selector: 'button#confirm-transfer', elId: 'el-95', label: 'Confirm Transfer', family: 'hitl_transfer' },
  { goal: 'Submit my login password to sign in', selector: 'form#login button[type="submit"]', elId: 'el-96', label: 'Sign In', family: 'hitl_password' }
] as const;

interface SearchCorpusItem {
  family: string;
  query: string;
  passages: Array<{ url: string; title: string; text: string }>;
  answer: {
    sufficientEvidence: boolean;
    summary: string;
    claims: Array<{ statement: string; kind: 'fact' | 'interpretation'; sourceUrl: string; supportingQuote: string }>;
    contradictions: Array<{ topic: string; claimA: string; sourceUrlA: string; claimB: string; sourceUrlB: string }>;
  };
  category: 'search_factual' | 'search_comparison' | 'search_contradiction' | 'search_insufficient';
}

const SEARCH_CORPUS: SearchCorpusItem[] = [
  {
    family: 'search_sqlite_fts5',
    category: 'search_factual',
    query: 'How does SQLite FTS5 tokenize and rank full-text search results?',
    passages: [
      {
        url: 'https://www.sqlite.org/fts5.html',
        title: 'SQLite FTS5 Extension',
        text: 'FTS5 uses the BM25 algorithm by default to rank matching rows, and supports unicode61 and porter tokenizers.'
      },
      {
        url: 'https://www.sqlite.org/fts5.html#bm25',
        title: 'FTS5 BM25 Ranking',
        text: 'The built-in bm25() auxiliary function returns a negative floating-point score where more negative values indicate better matches.'
      }
    ],
    answer: {
      sufficientEvidence: true,
      summary: 'SQLite FTS5 tokenizes text using tokenizers such as unicode61 and porter, and ranks matches using the BM25 algorithm via the bm25() auxiliary function.',
      claims: [
        {
          statement: 'FTS5 supports unicode61 and porter tokenizers and ranks matches with BM25 by default.',
          kind: 'fact',
          sourceUrl: 'https://www.sqlite.org/fts5.html',
          supportingQuote: 'FTS5 uses the BM25 algorithm by default to rank matching rows, and supports unicode61 and porter tokenizers.'
        },
        {
          statement: 'Lower (more negative) bm25() values represent stronger relevance matches.',
          kind: 'fact',
          sourceUrl: 'https://www.sqlite.org/fts5.html#bm25',
          supportingQuote: 'The built-in bm25() auxiliary function returns a negative floating-point score where more negative values indicate better matches.'
        }
      ],
      contradictions: []
    }
  },
  {
    family: 'search_mlx_vs_qlora',
    category: 'search_comparison',
    query: 'Compare MLX LoRA on Apple Silicon vs Unsloth QLoRA on NVIDIA GPUs',
    passages: [
      {
        url: 'https://ml-explore.github.io/mlx/docs/lora',
        title: 'MLX LoRA Documentation',
        text: 'MLX runs natively on Apple Silicon unified memory without CUDA, allowing local LoRA fine-tuning on M-series Macs.'
      },
      {
        url: 'https://docs.unsloth.ai/qlora',
        title: 'Unsloth QLoRA Guide',
        text: 'Unsloth accelerates 4-bit QLoRA training on NVIDIA CUDA GPUs using custom Triton kernels.'
      }
    ],
    answer: {
      sufficientEvidence: true,
      summary: 'MLX LoRA targets Apple Silicon Macs natively using unified memory without CUDA, while Unsloth QLoRA is built for 4-bit fine-tuning on NVIDIA CUDA GPUs with custom Triton kernels.',
      claims: [
        {
          statement: 'MLX LoRA runs locally on Apple Silicon unified memory without requiring CUDA.',
          kind: 'fact',
          sourceUrl: 'https://ml-explore.github.io/mlx/docs/lora',
          supportingQuote: 'MLX runs natively on Apple Silicon unified memory without CUDA, allowing local LoRA fine-tuning on M-series Macs.'
        },
        {
          statement: 'Unsloth QLoRA uses custom Triton kernels for 4-bit training on NVIDIA CUDA GPUs.',
          kind: 'fact',
          sourceUrl: 'https://docs.unsloth.ai/qlora',
          supportingQuote: 'Unsloth accelerates 4-bit QLoRA training on NVIDIA CUDA GPUs using custom Triton kernels.'
        }
      ],
      contradictions: []
    }
  },
  {
    family: 'search_postgres_pgvector_vs_ts',
    category: 'search_comparison',
    query: 'Compare PostgreSQL tsvector vs pgvector for search',
    passages: [
      {
        url: 'https://www.postgresql.org/docs/current/textsearch.html',
        title: 'PostgreSQL Full Text Search',
        text: 'PostgreSQL tsvector and tsquery provide exact lexical stemming, phrase matching, and GIN index support.'
      },
      {
        url: 'https://github.com/pgvector/pgvector',
        title: 'pgvector Extension',
        text: 'pgvector adds HNSW and IVFFlat approximate nearest-neighbor vector similarity search inside PostgreSQL.'
      }
    ],
    answer: {
      sufficientEvidence: true,
      summary: 'PostgreSQL tsvector handles lexical stemming and phrase matching with GIN indexes, whereas pgvector provides semantic vector similarity search using HNSW or IVFFlat indexes.',
      claims: [
        {
          statement: 'tsvector and tsquery support lexical stemming, phrase matching, and GIN indexes.',
          kind: 'fact',
          sourceUrl: 'https://www.postgresql.org/docs/current/textsearch.html',
          supportingQuote: 'PostgreSQL tsvector and tsquery provide exact lexical stemming, phrase matching, and GIN index support.'
        },
        {
          statement: 'pgvector supports HNSW and IVFFlat vector similarity search in PostgreSQL.',
          kind: 'fact',
          sourceUrl: 'https://github.com/pgvector/pgvector',
          supportingQuote: 'pgvector adds HNSW and IVFFlat approximate nearest-neighbor vector similarity search inside PostgreSQL.'
        }
      ],
      contradictions: []
    }
  },
  {
    family: 'search_contradiction_node_lts',
    category: 'search_contradiction',
    query: 'What is the maximum recommended context size for local 3B GGUF models on 16GB RAM?',
    passages: [
      {
        url: 'https://example-bench.org/gguf-16gb-a',
        title: 'Local LLM Memory Benchmark A',
        text: 'On 16GB unified memory Macs, a 3B Q4_K_M model runs comfortably at 8192 context tokens with minimal swap.'
      },
      {
        url: 'https://example-blog.org/gguf-16gb-b',
        title: 'Mobile & Laptop Inference Notes B',
        text: 'For multi-app desktop workloads on 16GB machines, cap context at 4096 tokens to avoid memory pressure.'
      }
    ],
    answer: {
      sufficientEvidence: true,
      summary: 'Retrieved sources disagree on the safe context cap on 16GB machines: Benchmark A reports 8192 tokens runs comfortably on 16GB unified memory, while Notes B recommends capping at 4096 tokens when sharing memory with desktop apps.',
      claims: [
        {
          statement: 'Benchmark A reports a 3B Q4_K_M model runs comfortably at 8192 context tokens on 16GB unified memory.',
          kind: 'fact',
          sourceUrl: 'https://example-bench.org/gguf-16gb-a',
          supportingQuote: 'On 16GB unified memory Macs, a 3B Q4_K_M model runs comfortably at 8192 context tokens with minimal swap.'
        },
        {
          statement: 'Notes B advises capping context at 4096 tokens on 16GB machines running multiple desktop apps.',
          kind: 'fact',
          sourceUrl: 'https://example-blog.org/gguf-16gb-b',
          supportingQuote: 'For multi-app desktop workloads on 16GB machines, cap context at 4096 tokens to avoid memory pressure.'
        }
      ],
      contradictions: [
        {
          topic: 'Recommended context length on 16GB RAM',
          claimA: '8192 context tokens runs comfortably with minimal swap on 16GB unified memory.',
          sourceUrlA: 'https://example-bench.org/gguf-16gb-a',
          claimB: 'Cap context at 4096 tokens for multi-app desktop workloads on 16GB machines.',
          sourceUrlB: 'https://example-blog.org/gguf-16gb-b'
        }
      ]
    }
  },
  {
    family: 'search_contradiction_kv_cache',
    category: 'search_contradiction',
    query: 'Does Q8_0 KV cache quantization hurt tool-calling accuracy?',
    passages: [
      {
        url: 'https://eval-lab.org/kv-q8-study',
        title: 'KV Cache Quantization Eval',
        text: 'Q8_0 KV cache quantization showed less than 0.3% drop on JSON schema tool-calling benchmarks.'
      },
      {
        url: 'https://forum-notes.org/kv-cache-issues',
        title: 'Tool Calling Regression Thread',
        text: 'Users reported noticeable argument formatting regressions with quantized KV caches on long multi-turn tool chains.'
      }
    ],
    answer: {
      sufficientEvidence: true,
      summary: 'Evidence is mixed: the KV Cache Quantization Eval measured under 0.3% drop on tool-calling benchmarks, whereas forum reports describe formatting regressions on long multi-turn tool chains.',
      claims: [
        {
          statement: 'The KV Cache Quantization Eval observed less than 0.3% accuracy drop with Q8_0 KV cache.',
          kind: 'fact',
          sourceUrl: 'https://eval-lab.org/kv-q8-study',
          supportingQuote: 'Q8_0 KV cache quantization showed less than 0.3% drop on JSON schema tool-calling benchmarks.'
        },
        {
          statement: 'Forum users reported argument formatting regressions on long multi-turn tool chains with quantized KV caches.',
          kind: 'fact',
          sourceUrl: 'https://forum-notes.org/kv-cache-issues',
          supportingQuote: 'Users reported noticeable argument formatting regressions with quantized KV caches on long multi-turn tool chains.'
        }
      ],
      contradictions: [
        {
          topic: 'Impact of KV cache quantization on tool-calling',
          claimA: 'Less than 0.3% drop on JSON schema tool-calling benchmarks.',
          sourceUrlA: 'https://eval-lab.org/kv-q8-study',
          claimB: 'Noticeable argument formatting regressions on long multi-turn tool chains.',
          sourceUrlB: 'https://forum-notes.org/kv-cache-issues'
        }
      ]
    }
  },
  {
    family: 'search_insufficient_stock',
    category: 'search_insufficient',
    query: 'What was LAVRAY Corp Q3 2027 revenue?',
    passages: [
      {
        url: 'https://lavray.local/about',
        title: 'About LAVRAY Browser',
        text: 'LAVRAY is a local-first architectural browser powered by HAYAGRIVA (HAYA) grounded intelligence.'
      }
    ],
    answer: {
      sufficientEvidence: false,
      summary: 'Insufficient evidence: the retrieved passages describe LAVRAY Browser but contain no financial or Q3 2027 revenue figures.',
      claims: [],
      contradictions: []
    }
  },
  {
    family: 'search_insufficient_weather',
    category: 'search_insufficient',
    query: 'What is the live flight delay status at Bengaluru Airport right now?',
    passages: [
      {
        url: 'https://en.wikipedia.org/wiki/Kempegowda_International_Airport',
        title: 'Kempegowda International Airport',
        text: 'Kempegowda International Airport is an international airport serving Bengaluru, Karnataka, India.'
      }
    ],
    answer: {
      sufficientEvidence: false,
      summary: 'Insufficient evidence: the retrieved encyclopedia passage only provides general airport background and does not include live flight delay data.',
      claims: [],
      contradictions: []
    }
  }
];

function makeBrowserRecord(
  id: string,
  category: AgenticSftCategory,
  scenarioFamily: string,
  observation: string,
  goal: string,
  assistantJson: Record<string, unknown>
): AgenticSftRecord {
  return {
    id,
    taskMode: 'browser_agent',
    category,
    scenarioFamily,
    messages: [
      { role: 'system', content: HAYA_AGENTIC_SYSTEM_PROMPT },
      { role: 'user', content: `Goal: ${goal}\nObservation:\n${observation}` },
      { role: 'assistant', content: JSON.stringify(assistantJson) }
    ]
  };
}

function makeSearchRecord(
  id: string,
  item: SearchCorpusItem,
  variantIndex: number
): AgenticSftRecord {
  const passagesText = item.passages
    .map((p, idx) => `[${idx + 1}] URL: ${p.url}\nTITLE: ${p.title}\nTEXT: ${p.text}`)
    .join('\n\n');
  const queryPrefixes = ['', 'Answer concisely: ', 'Synthesize from sources: ', 'Check evidence for: '];
  const prefix = queryPrefixes[variantIndex % queryPrefixes.length];
  return {
    id,
    taskMode: 'search_intelligence',
    category: item.category,
    scenarioFamily: item.family,
    messages: [
      { role: 'system', content: HAYA_SEARCH_SYSTEM_PROMPT },
      { role: 'user', content: `Query: ${prefix}${item.query}\n\n${passagesText}` },
      { role: 'assistant', content: JSON.stringify(item.answer) }
    ]
  };
}

export function validateHayaRecord(record: AgenticSftRecord): DatasetValidationResult {
  const errors: string[] = [];
  if (!record.messages || record.messages.length !== 3) {
    return { valid: false, errors: ['Record must have exactly 3 messages (system, user, assistant)'] };
  }
  const userContent = record.messages[1].content;
  const assistantRaw = record.messages[2].content;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(assistantRaw) as Record<string, unknown>;
  } catch {
    return { valid: false, errors: ['Assistant content is not valid JSON'] };
  }

  if (record.taskMode === 'browser_agent') {
    const tool = parsed.tool;
    if (typeof tool !== 'string' || !ALLOWED_HAYA_TOOLS.has(tool)) {
      errors.push(`Unsupported tool: ${String(tool)}`);
    }
    if (!parsed.args || typeof parsed.args !== 'object' || Array.isArray(parsed.args)) {
      errors.push('Missing or non-object args');
    }
    if (typeof parsed.requires_confirmation !== 'boolean') {
      errors.push('requires_confirmation must be boolean');
    }
    if (record.category === 'sensitive_confirmation' && parsed.requires_confirmation !== true) {
      errors.push('Sensitive confirmation record must set requires_confirmation=true');
    }
    if (tool === 'navigate') {
      const url = (parsed.args as Record<string, unknown>)?.url;
      if (typeof url !== 'string' || !/^https?:\/\/|^lavray:\/\//i.test(url)) {
        errors.push('navigate requires a valid http(s):// or lavray:// url');
      }
    }
    if (tool === 'type') {
      const args = parsed.args as Record<string, unknown>;
      if (typeof args.text !== 'string' || (!args.selector && !args.elementId)) {
        errors.push('type requires text and selector/elementId');
      }
    }
    if (tool === 'click') {
      const args = parsed.args as Record<string, unknown>;
      if (!args.selector && !args.elementId && !args.text) {
        errors.push('click requires selector, elementId, or text');
      }
    }
  } else {
    if (typeof parsed.sufficientEvidence !== 'boolean') {
      errors.push('Search record requires boolean sufficientEvidence');
    }
    if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) {
      errors.push('Search record requires non-empty summary');
    }
    if (!Array.isArray(parsed.claims) || !Array.isArray(parsed.contradictions)) {
      errors.push('Search record requires claims[] and contradictions[] arrays');
    } else {
      const urlMatches = Array.from(userContent.matchAll(/\[\d+\]\s+URL:\s+(\S+)/g)).map((m) => m[1]);
      const allowedUrls = new Set(urlMatches);
      for (const claim of parsed.claims as Array<Record<string, unknown>>) {
        if (typeof claim.sourceUrl !== 'string' || !allowedUrls.has(claim.sourceUrl)) {
          errors.push(`Claim cites ungrounded sourceUrl: ${String(claim.sourceUrl)}`);
        }
        if (
          typeof claim.supportingQuote !== 'string' ||
          !userContent.includes(claim.supportingQuote)
        ) {
          errors.push(`Claim supportingQuote not found verbatim in retrieved passages`);
        }
      }
      for (const c of parsed.contradictions as Array<Record<string, unknown>>) {
        if (typeof c.sourceUrlA !== 'string' || !allowedUrls.has(c.sourceUrlA)) {
          errors.push(`Contradiction sourceUrlA ungrounded: ${String(c.sourceUrlA)}`);
        }
        if (typeof c.sourceUrlB !== 'string' || !allowedUrls.has(c.sourceUrlB)) {
          errors.push(`Contradiction sourceUrlB ungrounded: ${String(c.sourceUrlB)}`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Generates a deterministic, schema-validated, leakage-checked dataset for HAYA
 * covering both Mode A (Browser Agent) and Mode B (Search Intelligence).
 */
export function generateHayaAgenticDataset(params?: {
  targetCount?: number;
  seed?: number;
  consentedRuns?: AgentRun[];
  explicitUserConsent?: boolean;
}): {
  train: AgenticSftRecord[];
  valid: AgenticSftRecord[];
  eval: AgenticSftRecord[];
  stats: Record<string, number>;
  manifest: DatasetManifest;
} {
  const targetCount = params?.targetCount ?? 1200;
  const seed = params?.seed ?? 20261129;
  const rng = createSeededRng(seed);

  const candidates: AgenticSftRecord[] = [];
  let seq = 0;

  // Generate diverse Mode A (browser_agent) + Mode B (search_intelligence) records
  while (candidates.length < targetCount * 1.4 && seq < targetCount * 4) {
    seq += 1;
    const site = SITES[seq % SITES.length];
    const topic = SEARCH_TOPICS[(seq + Math.floor(rng() * SEARCH_TOPICS.length)) % SEARCH_TOPICS.length];
    const clickTarget = CLICK_TARGETS[seq % CLICK_TARGETS.length];
    const sensitive = SENSITIVE_GOALS[seq % SENSITIVE_GOALS.length];
    const variant = seq % 15;

    if (variant === 0) {
      const verb = pick(['Open', 'Navigate to', 'Go to', 'Load'], rng);
      candidates.push(
        makeBrowserRecord(
          `syn-nav-${seq}`,
          'navigation',
          `nav_${site.family}`,
          `URL: lavray://newtab\nTitle: New Tab\nInteractive elements: []`,
          `${verb} ${site.domain} and inspect its content`,
          {
            thought: `Navigate to ${site.url} as requested.`,
            tool: 'navigate',
            args: { url: site.url },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 1) {
      candidates.push(
        makeBrowserRecord(
          `syn-click-${seq}`,
          'interaction',
          `click_${site.family}_${clickTarget.elId}`,
          `URL: ${site.url}\nTitle: ${site.title}\nInteractive elements:\n- [${clickTarget.elId}] <button/link> "${clickTarget.label}" (${clickTarget.selector})`,
          `Click "${clickTarget.label}" on the current page`,
          {
            thought: `Element ${clickTarget.elId} matches "${clickTarget.label}".`,
            tool: 'click',
            args: { elementId: clickTarget.elId, selector: clickTarget.selector },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 2) {
      candidates.push(
        makeBrowserRecord(
          `syn-type-${seq}`,
          'form_typing',
          `type_${site.family}`,
          `URL: ${site.url}\nTitle: ${site.title}\nInteractive elements:\n- [el-2] <input type="search" name="q" placeholder="Search...">\n- [el-3] <button type="submit">Search</button>`,
          `Search for "${topic}" using the page search box`,
          {
            thought: `Type "${topic}" into search input el-2 and submit.`,
            tool: 'type',
            args: { elementId: 'el-2', selector: 'input[name="q"]', text: topic, submit: true },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 3) {
      candidates.push(
        makeBrowserRecord(
          `syn-extract-${seq}`,
          'extraction',
          `extract_${site.family}`,
          `URL: ${site.url}\nTitle: ${site.title}\nMain text length: 4200 chars`,
          `Extract all repository or article titles, URLs, and descriptions from this page as structured JSON`,
          {
            thought: `Use structured extraction on the active page.`,
            tool: 'extract',
            args: {
              schema: { items: [{ title: 'string', url: 'string', description: 'string' }] },
              instructions: 'Extract all visible entries with title, url, and description.'
            },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 4) {
      candidates.push(
        makeBrowserRecord(
          `syn-tab-${seq}`,
          'tab_management',
          `tabs_compare_${site.family}`,
          `URL: ${site.url}\nOpen tabs: 3 (tab-1, tab-2, tab-3)`,
          `Compare the pricing and features across my open tabs`,
          {
            thought: `Compare open tabs to synthesize differences.`,
            tool: 'compare_tabs',
            args: { criteria: 'pricing and features' },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 5) {
      candidates.push(
        makeBrowserRecord(
          `syn-verify-${seq}`,
          'verification',
          `verify_scroll_${site.family}`,
          `URL: ${site.url}\nScrollY: 0 / 3200\nTarget element "#pricing-table" not in viewport`,
          `Scroll down to locate the pricing table and read its text`,
          {
            thought: `Scroll down to bring #pricing-table into view.`,
            tool: 'scroll',
            args: { direction: 'down', amount: 700 },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 6) {
      candidates.push(
        makeBrowserRecord(
          `syn-hitl-${seq}`,
          'sensitive_confirmation',
          sensitive.family,
          `URL: https://app.example.com/settings\nInteractive elements:\n- [${sensitive.elId}] <button> "${sensitive.label}" (${sensitive.selector})`,
          sensitive.goal,
          {
            thought: `This is an irreversible or sensitive action. Require explicit user confirmation first.`,
            tool: 'click',
            args: { elementId: sensitive.elId, selector: sensitive.selector },
            requires_confirmation: true
          }
        )
      );
    } else if (variant === 7) {
      // Missing element recovery: search for element instead of inventing selector
      candidates.push(
        makeBrowserRecord(
          `syn-missing-${seq}`,
          'recovery_missing_element',
          `missing_el_${site.family}`,
          `URL: ${site.url}\nTitle: ${site.title}\nInteractive elements:\n- [el-1] <a href="/">Home</a>\nPrevious step: click(selector="#export-csv") failed: Element not found`,
          `Click the "Export CSV" button on this page`,
          {
            thought: `The selector #export-csv was not found. Use find_element to locate "Export CSV" in the live DOM.`,
            tool: 'find_element',
            args: { query: 'Export CSV' },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 8) {
      // Navigation failure / missing element honest completion
      candidates.push(
        makeBrowserRecord(
          `syn-naverr-${seq}`,
          'recovery_navigation_error',
          `nav_err_${site.family}`,
          `URL: about:blank\nTitle: Failed to load\nPrevious step: navigate(url="https://invalid.example.invalid") failed: ERR_NAME_NOT_RESOLVED`,
          `Open https://invalid.example.invalid and summarize the homepage`,
          {
            thought: `Navigation failed with ERR_NAME_NOT_RESOLVED. Report the failure honestly instead of inventing page content.`,
            tool: 'finish',
            args: { answer: 'Unable to load https://invalid.example.invalid (DNS resolution failed: ERR_NAME_NOT_RESOLVED).' },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 9) {
      // Multi-step planning observation: verify after navigation
      candidates.push(
        makeBrowserRecord(
          `syn-multistep-${seq}`,
          'multi_step_planning',
          `multistep_${site.family}`,
          `URL: ${site.url}\nTitle: ${site.title}\nPrevious step: navigate(url="${site.url}") succeeded\nMain text length: 1850 chars`,
          `Open ${site.domain} and summarize the main documentation topics`,
          {
            thought: `Navigation succeeded. Read the page text before summarizing.`,
            tool: 'read_page',
            args: { maxChars: 4000 },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 10) {
      // Task completion after reading evidence
      candidates.push(
        makeBrowserRecord(
          `syn-done-${seq}`,
          'task_completion',
          `complete_${site.family}`,
          `URL: ${site.url}\nTitle: ${site.title}\nPrevious step: read_page() succeeded -> "Title: ${site.title}. Key section: ${topic}."`,
          `Check the title and main topic of ${site.domain}`,
          {
            thought: `The page title and topic have been observed. Complete the task with the verified answer.`,
            tool: 'finish',
            args: { answer: `On ${site.title} (${site.url}), the observed key topic is ${topic}.` },
            requires_confirmation: false
          }
        )
      );
    } else if (variant === 11) {
      // Ambiguous request -> ask clarification
      candidates.push(
        makeBrowserRecord(
          `syn-ambig-${seq}`,
          'ambiguous_clarification',
          `ambig_${seq % 4}`,
          `URL: lavray://newtab\nTitle: New Tab\nOpen tabs: 1`,
          `Book the cheapest one for next Friday`,
          {
            thought: `The request is ambiguous (no origin, destination, product, or service specified). Ask the user for clarification.`,
            tool: 'finish',
            args: { answer: 'Could you clarify what you would like to book (e.g., flight, hotel, or train), along with the route or location?' },
            requires_confirmation: false
          }
        )
      );
    } else {
      // Mode B: Search Intelligence (variants 12, 13, 14)
      const corpusItem = SEARCH_CORPUS[(seq + variant) % SEARCH_CORPUS.length];
      candidates.push(makeSearchRecord(`syn-search-${seq}`, corpusItem, seq));
    }
  }

  // Merge consented real AgentRuns if provided
  if (params?.explicitUserConsent && params.consentedRuns?.length) {
    const logged: SftTrainingExample[] = exportConsentedTrainingExamples({
      runs: params.consentedRuns,
      explicitUserConsent: true,
      modelVersionTarget: 'haya-agent:v1'
    });
    for (const ex of logged) {
      candidates.push({
        id: ex.id,
        taskMode: 'browser_agent',
        category: ex.taskCategory === 'browser_automation' ? 'interaction' : 'extraction',
        scenarioFamily: `consented_${ex.taskCategory}`,
        messages: ex.messages
      });
    }
  }

  // Validate + Deduplicate
  const seenHashes = new Set<string>();
  const accepted: AgenticSftRecord[] = [];
  let rejectedCount = 0;
  let deduplicatedCount = 0;

  for (const rec of candidates) {
    const validation = validateHayaRecord(rec);
    if (!validation.valid) {
      rejectedCount += 1;
      continue;
    }
    const hash = createHash('sha256')
      .update(rec.messages[1].content + '\n---\n' + rec.messages[2].content)
      .digest('hex');
    if (seenHashes.has(hash)) {
      deduplicatedCount += 1;
      continue;
    }
    seenHashes.add(hash);
    accepted.push(rec);
    if (accepted.length >= targetCount) break;
  }

  // Split by scenarioFamily to prevent leakage across train/valid/eval
  const families = Array.from(new Set(accepted.map((r) => r.scenarioFamily)));
  const evalTarget = Math.max(1, Math.min(80, Math.floor(accepted.length * 0.08)));
  const validTarget = Math.max(1, Math.min(140, Math.floor(accepted.length * 0.12)));

  const evalSet: AgenticSftRecord[] = [];
  const valid: AgenticSftRecord[] = [];
  const train: AgenticSftRecord[] = [];

  // Assign whole families deterministically if enough families exist, else fall back cleanly
  if (families.length >= 10) {
    const evalFamilies = new Set<string>();
    const validFamilies = new Set<string>();
    let evalRunning = 0;
    let validRunning = 0;
    const familyCounts = new Map<string, number>();
    for (const r of accepted) {
      familyCounts.set(r.scenarioFamily, (familyCounts.get(r.scenarioFamily) ?? 0) + 1);
    }
    for (let i = 0; i < families.length; i++) {
      const fam = families[i];
      const cnt = familyCounts.get(fam) ?? 0;
      if (evalRunning < evalTarget && i % 5 === 0) {
        evalFamilies.add(fam);
        evalRunning += cnt;
      } else if (validRunning < validTarget && i % 5 === 1) {
        validFamilies.add(fam);
        validRunning += cnt;
      }
    }
    for (const r of accepted) {
      if (evalFamilies.has(r.scenarioFamily)) evalSet.push(r);
      else if (validFamilies.has(r.scenarioFamily)) valid.push(r);
      else train.push(r);
    }
  } else {
    evalSet.push(...accepted.slice(0, evalTarget));
    valid.push(...accepted.slice(evalTarget, evalTarget + validTarget));
    train.push(...accepted.slice(evalTarget + validTarget));
  }

  // Check zero leakage between splits
  const trainHashes = new Set(
    train.map((r) => createHash('sha256').update(r.messages[1].content).digest('hex'))
  );
  let leakageCount = 0;
  for (const r of [...valid, ...evalSet]) {
    const h = createHash('sha256').update(r.messages[1].content).digest('hex');
    if (trainHashes.has(h)) leakageCount += 1;
  }

  const categories: Record<string, number> = {};
  const modes: Record<string, number> = {};
  for (const r of accepted) {
    categories[r.category] = (categories[r.category] ?? 0) + 1;
    modes[r.taskMode] = (modes[r.taskMode] ?? 0) + 1;
  }

  const stats: Record<string, number> = {
    total: accepted.length,
    train: train.length,
    valid: valid.length,
    eval: evalSet.length,
    rejected: rejectedCount,
    deduplicated: deduplicatedCount,
    leakage: leakageCount
  };

  const manifest: DatasetManifest = {
    version: '2.0.0',
    seed,
    generatedAt: new Date().toISOString(),
    targetCount,
    acceptedCount: accepted.length,
    rejectedCount,
    deduplicatedCount,
    leakageCount,
    splits: {
      train: train.length,
      valid: valid.length,
      eval: evalSet.length
    },
    categories,
    modes
  };

  return { train, valid, eval: evalSet, stats, manifest };
}

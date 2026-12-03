import type { ResearchSubIntent, SearchIntent, SearchMode, SearchQueryUnderstanding } from '@shared/types';
import { editDistanceBounded, tokenizeText } from '@shared/text-utils';
import type { AiOrchestrator } from '../ai/ai-orchestrator';

const STOPWORDS = new Set([
  'the', 'is', 'a', 'an', 'of', 'in', 'on', 'for', 'to', 'and', 'or', 'what', 'how', 'why',
  'when', 'where', 'who', 'which', 'with', 'from', 'by', 'as', 'at', 'are', 'was', 'were',
  'do', 'does', 'did', 'can', 'could', 'should', 'would', 'about', 'into', 'between'
]);

const SYNONYM_EXPANSIONS: Record<string, string[]> = {
  auth: ['authentication', 'oauth', 'jwt'],
  security: ['vulnerability', 'ssrf', 'csrf', 'xss'],
  search: ['retrieval', 'ranking', 'indexing'],
  db: ['database', 'postgresql', 'sqlite'],
  postgres: ['postgresql', 'tsvector'],
  docs: ['documentation', 'reference', 'guide'],
  speed: ['latency', 'performance', 'benchmark'],
  fast: ['latency', 'performance', 'throughput'],
  container: ['docker', 'kubernetes', 'oci'],
  containers: ['docker', 'kubernetes'],
  llm: ['language model', 'inference'],
  slm: ['small language model', 'edge llm'],
  rag: ['retrieval augmented generation', 'dense retrieval'],
  bm25: ['lexical retrieval', 'okapi bm25'],
  cot: ['chain of thought', 'reasoning'],
  rlhf: ['reinforcement learning from human feedback', 'alignment'],
  dpo: ['direct preference optimization', 'preference alignment'],
  vlm: ['vision language model', 'multimodal'],
  moe: ['mixture of experts', 'sparse routing'],
  lora: ['low rank adaptation', 'parameter efficient fine tuning'],
  gnn: ['graph neural network'],
  ner: ['named entity recognition'],
  ir: ['information retrieval'],
  nlp: ['natural language processing'],
  ai: ['artificial intelligence', 'model'],
  js: ['javascript', 'ecmascript'],
  ts: ['typescript'],
  k8s: ['kubernetes'],
  cache: ['caching', 'redis', 'ttl'],
  error: ['exception', 'troubleshooting', 'fix']
};

const TECH_HINT_RE =
  /\b(api|sdk|docs|documentation|reference|error\s+code|typescript|javascript|python|rust|golang|java|postgres|postgresql|sqlite|kubernetes|k8s|docker|react|electron|http\/?3|quic|ssrf|oauth|jwt|fts5|bm25|tsvector|nginx|redis|linux|git|sql|css|html|async|regex)\b|[a-z]+\.[a-z]+\(|[a-z]+_[a-z]+|::|->|\bc\+\+|\bc#/i;

const COMPARATIVE_RE =
  /\b(vs\.?|versus|compare|comparison|difference\s+between|pros\s+and\s+cons|better\s+than|alternatives?\s+to)\b/i;

const TEMPORAL_RE =
  /\b(today|breaking|just\s+now|this\s+week|recent|latest|newest|current|release\s+notes|news|202[4-9]|2030)\b/i;

const PERSONAL_RE = /\b(my\s+bookmarks|my\s+notes|saved|remembered|in\s+my\s+memory|open\s+tabs)\b/i;

const RESEARCH_LIT_REVIEW_RE =
  /\b(literature\s+review|systematic\s+review|survey|state\s+of\s+the\s+art|sota|meta-analysis|overview\s+of\s+studies)\b/i;
const RESEARCH_PAPER_RE =
  /\b(papers?|arxiv|doi|preprints?|journal|proceedings|citation|cited\s+by|et\s+al|benchmark\s+dataset)\b/i;
const RESEARCH_METHOD_COMPARE_RE =
  /\b(compare|comparison|versus|vs\.?|trade-?offs?|ablation|outperform|benchmarking|methodolog(?:y|ies)|architecture\s+comparison)\b/i;
const RESEARCH_EVIDENCE_RE =
  /\b(evidence|empirical|clinical\s+trial|randomized|p-value|confidence\s+interval|replicate|reproduc|verify|contradict|limitation)\b/i;
const RESEARCH_GAP_RE =
  /\b(research\s+gap|open\s+problem|future\s+work|unsolved|unresolved|challenge|bottleneck|failure\s+mode)\b/i;

function classifyResearchSubIntent(lower: string, explicitMode?: SearchMode): ResearchSubIntent | null {
  if (RESEARCH_GAP_RE.test(lower)) return 'gap_exploration';
  if (RESEARCH_EVIDENCE_RE.test(lower)) return 'evidence_verification';
  if (RESEARCH_METHOD_COMPARE_RE.test(lower)) return 'methodology_comparison';
  if (RESEARCH_LIT_REVIEW_RE.test(lower)) return 'literature_review';
  if (RESEARCH_PAPER_RE.test(lower) || explicitMode === 'research') return 'paper_discovery';
  return null;
}

function buildResearchSubquestions(
  cleanQuery: string,
  subIntent: ResearchSubIntent | null,
  coreTokens: string[]
): string[] {
  if (!subIntent) return [];
  const topic = coreTokens.slice(0, 6).join(' ') || cleanQuery;
  const subquestions: string[] = [];

  if (subIntent === 'methodology_comparison') {
    const vsParts = cleanQuery.split(/\b(?:vs\.?|versus|compared\s+to|and)\b/i).map((s) => s.trim()).filter(Boolean);
    if (vsParts.length >= 2) {
      subquestions.push(`${vsParts[0]} architecture methodology benchmarks`);
      subquestions.push(`${vsParts[1]} architecture methodology benchmarks`);
      subquestions.push(`${vsParts[0]} vs ${vsParts[1]} empirical evaluation limitations`);
    } else {
      subquestions.push(`${topic} methodology comparison`);
      subquestions.push(`${topic} empirical benchmarks limitations`);
    }
  } else if (subIntent === 'literature_review') {
    subquestions.push(`${topic} survey systematic review`);
    subquestions.push(`${topic} key papers foundational methods`);
    subquestions.push(`${topic} recent benchmarks open challenges`);
  } else if (subIntent === 'evidence_verification') {
    subquestions.push(`${topic} empirical results study`);
    subquestions.push(`${topic} limitations replication failure cases`);
  } else if (subIntent === 'gap_exploration') {
    subquestions.push(`${topic} open problems limitations`);
    subquestions.push(`${topic} future directions recent papers`);
  } else if (subIntent === 'paper_discovery' && coreTokens.length >= 3) {
    subquestions.push(`${topic} paper arxiv`);
    subquestions.push(`${topic} benchmark evaluation`);
  }

  return Array.from(new Set(subquestions.map((s) => s.trim()).filter(Boolean))).slice(0, 3);
}

const NAVIGATIONAL_BRAND_HINTS = new Set([
  'github', 'wikipedia', 'stackoverflow', 'mdn', 'postgresql', 'electron', 'kubernetes',
  'nodejs', 'python', 'rust', 'arxiv', 'docker', 'sqlite', 'ietf', 'owasp', 'youtube', 'reddit'
]);

const TYPO_VOCABULARY = [
  'postgresql', 'typescript', 'javascript', 'kubernetes', 'electron', 'authentication',
  'authorization', 'documentation', 'architecture', 'performance', 'comparison', 'retrieval',
  'embedding', 'encryption', 'benchmark', 'programming', 'framework', 'containers',
  'deployment', 'database', 'algorithm', 'security', 'wikipedia', 'middleware', 'observability',
  'synchronization', 'configuration', 'react', 'python', 'sqlite', 'docker', 'github',
  'weather', 'temperature', 'forecast', 'currency', 'exchange', 'calculator', 'converter',
  'translate', 'dictionary', 'definition', 'youtube', 'instagram', 'facebook', 'whatsapp',
  'bengaluru', 'bangalore', 'hyderabad', 'mumbai', 'chennai', 'delhi', 'kolkata', 'london',
  'newyork', 'tokyo', 'singapore', 'sanfrancisco', 'restaurant', 'restaurants', 'hospital',
  'pharmacy', 'airport', 'shopping', 'headphones', 'smartphone', 'laptop', 'monitor',
  'keyboard', 'mechanical', 'wireless', 'bluetooth', 'battery', 'charger', 'samsung',
  'iphone', 'android', 'windows', 'macos', 'ubuntu', 'linux', 'browser', 'adblocker',
  'privacy', 'search', 'engine', 'streaming', 'download', 'downloads', 'schedule', 'calendar',
  'football', 'cricket', 'highlights', 'movies', 'music', 'recipes', 'fitness', 'workout',
  'medicine', 'symptoms', 'tutorial', 'examples', 'interview', 'questions', 'mistakes'
];

function maybeCorrectTypo(token: string): string | null {
  if (token.length < 5 || /[0-9._+/:#-]/.test(token)) return null;
  if (TYPO_VOCABULARY.includes(token)) return null;

  let best: string | null = null;
  let bestDist = 3;
  let tie = false;

  for (const candidate of TYPO_VOCABULARY) {
    const maxDist = token.length >= 8 ? 2 : 1;
    const dist = editDistanceBounded(token, candidate, maxDist);
    if (dist <= maxDist) {
      if (dist < bestDist) {
        bestDist = dist;
        best = candidate;
        tie = false;
      } else if (dist === bestDist) {
        tie = true;
      }
    }
  }
  return best && !tie ? best : null;
}

export class QueryUnderstandingEngine {
  constructor(private readonly aiOrchestrator?: AiOrchestrator) {}

  public analyzeDeterministic(
    rawQuery: string,
    explicitMode?: SearchMode,
    options?: { disableTypoCorrection?: boolean }
  ): SearchQueryUnderstanding {
    const trimmed = rawQuery.trim();

    // 1. Extract quoted exact phrases before stripping punctuation
    const exactPhrases: string[] = [];
    let remainder = trimmed.replace(/"([^"]{2,120})"/g, (_m, phrase: string) => {
      const cleanPhrase = phrase.trim().replace(/\s+/g, ' ');
      if (cleanPhrase) exactPhrases.push(cleanPhrase);
      return ` ${cleanPhrase} `;
    });

    // 2. Extract search operators: site:, -site:, -term
    const siteFilters: string[] = [];
    const excludeDomains: string[] = [];
    const excludedTerms: string[] = [];

    remainder = remainder.replace(/(^|\s)(-?)site:([a-z0-9.-]+\.[a-z]{2,})/gi, (_m, sp, neg, dom: string) => {
      const cleanDom = dom.toLowerCase().trim();
      if (neg === '-') {
        if (!excludeDomains.includes(cleanDom)) excludeDomains.push(cleanDom);
      } else if (!siteFilters.includes(cleanDom)) {
        siteFilters.push(cleanDom);
      }
      return sp;
    });

    remainder = remainder.replace(/(^|\s)-([a-z0-9_.-]{2,})\b/gi, (_m, sp, term: string) => {
      const clean = term.toLowerCase();
      if (!excludedTerms.includes(clean)) excludedTerms.push(clean);
      return sp;
    });

    const cleanQuery = remainder.replace(/\s+/g, ' ').trim();
    const lower = cleanQuery.toLowerCase();

    // 3. Extract technical tokens & syntax-bearing identifiers
    const technicalTokens: string[] = [];
    for (const rawTok of cleanQuery.split(/\s+/)) {
      if (
        /^(c\+\+|c#|f#|\.net)$/i.test(rawTok) ||
        /[a-z0-9]+[_./:-][a-z0-9]+/i.test(rawTok) ||
        /^[a-z]+[A-Z][a-zA-Z0-9]*$/.test(rawTok) ||
        /^\d{3,4}$/.test(rawTok)
      ) {
        technicalTokens.push(rawTok.toLowerCase());
      }
    }

    // 4. Temporal detection
    const yearMatches = trimmed.match(/\b(20\d{2})\b/g) || [];
    let timeHint: SearchQueryUnderstanding['temporalIntent']['timeHint'];
    if (/\b(today|breaking|just now)\b/i.test(lower)) timeHint = 'today';
    else if (/\b(this week|recent|latest|newest|current)\b/i.test(lower)) timeHint = 'recent';
    else if (/\bthis month\b/i.test(lower)) timeHint = 'month';
    else if (/\bthis year\b/i.test(lower) || yearMatches.length > 0) timeHint = 'year';

    // 5. Intent classification
    const allCleanTokens = tokenizeText(cleanQuery);
    const nonStopTokens = allCleanTokens.filter((t) => !STOPWORDS.has(t));
    const looksLikeDomainOrHost = /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(cleanQuery);
    const isShortBrandNav =
      nonStopTokens.length >= 1 &&
      nonStopTokens.length <= 2 &&
      !COMPARATIVE_RE.test(lower) &&
      !TEMPORAL_RE.test(lower) &&
      (looksLikeDomainOrHost ||
        (nonStopTokens.length === 1 && NAVIGATIONAL_BRAND_HINTS.has(nonStopTokens[0])) ||
        (/\b(login|homepage|official\s+site|download)\b/i.test(lower) && nonStopTokens.length <= 3));

    let intent: SearchIntent = 'informational';
    if (COMPARATIVE_RE.test(lower)) {
      intent = 'comparative';
    } else if (PERSONAL_RE.test(lower)) {
      intent = 'personal_knowledge';
    } else if (looksLikeDomainOrHost || isShortBrandNav) {
      intent = 'navigational';
    } else if (TECH_HINT_RE.test(cleanQuery) || technicalTokens.length > 0) {
      intent = 'technical_docs';
    } else if (timeHint === 'today' || timeHint === 'recent' || /\bnews\b/i.test(lower)) {
      intent = 'temporal_news';
    }

    const modeByIntent: Record<SearchIntent, SearchMode> = {
      informational: 'web',
      navigational: 'web',
      comparative: 'research',
      temporal_news: 'news',
      technical_docs: 'docs',
      personal_knowledge: 'personal_knowledge'
    };
    const researchSubIntent = classifyResearchSubIntent(lower, explicitMode);
    const isComplexResearch =
      Boolean(researchSubIntent) &&
      (explicitMode === 'research' ||
        intent === 'comparative' ||
        nonStopTokens.length >= 5 ||
        RESEARCH_LIT_REVIEW_RE.test(lower) ||
        RESEARCH_EVIDENCE_RE.test(lower) ||
        RESEARCH_GAP_RE.test(lower));

    const recommendedMode = explicitMode ?? (isComplexResearch ? 'research' : modeByIntent[intent]);

    // 6. Entity extraction (capitalized phrases, dotted hosts, tech acronyms)
    const entities: string[] = [];
    const capMatches = trimmed.match(/\b[A-Z][a-zA-Z0-9_-]{1,}(?:\s+[A-Z][a-zA-Z0-9_-]{1,})*\b/g) || [];
    for (const m of capMatches) {
      if (!entities.includes(m)) entities.push(m);
    }

    // 7. Typo correction (only for non-technical, non-quoted tokens unless disabled)
    const correctedTokens: string[] = [];
    let hadTypoCorrection = false;
    for (const t of nonStopTokens) {
      const fixed = !options?.disableTypoCorrection && exactPhrases.length === 0 ? maybeCorrectTypo(t) : null;
      if (fixed) {
        correctedTokens.push(fixed);
        hadTypoCorrection = true;
      } else {
        correctedTokens.push(t);
      }
    }

    const coreTokens = Array.from(new Set(correctedTokens.length > 0 ? correctedTokens : allCleanTokens));
    const normalizedQuery = coreTokens.join(' ') || lower;
    const isExactMatchQuery = exactPhrases.length > 0 || technicalTokens.length >= 2 || looksLikeDomainOrHost;

    // 8. Selective query expansion (never pollute exact-match or navigational queries)
    const expandedTerms: string[] = [];
    if (!isExactMatchQuery && intent !== 'navigational') {
      for (const t of coreTokens) {
        const syns = SYNONYM_EXPANSIONS[t];
        if (!syns) continue;
        for (const s of syns) {
          if (!coreTokens.includes(s) && !expandedTerms.includes(s)) {
            expandedTerms.push(s);
          }
        }
      }
    }

    const subquestions = isComplexResearch
      ? buildResearchSubquestions(cleanQuery || trimmed, researchSubIntent, coreTokens)
      : [];

    const rewrittenQueries: string[] = [cleanQuery || trimmed];
    if (hadTypoCorrection && normalizedQuery) {
      rewrittenQueries.unshift(normalizedQuery);
    } else if (normalizedQuery && normalizedQuery !== lower) {
      rewrittenQueries.push(normalizedQuery);
    }
    if (expandedTerms.length > 0 && (coreTokens.length <= 5 || isComplexResearch)) {
      rewrittenQueries.push(`${normalizedQuery} ${expandedTerms.slice(0, 2).join(' ')}`);
    }
    if (!isExactMatchQuery) {
      for (const sq of subquestions) {
        if (rewrittenQueries.length >= 4) break;
        if (!rewrittenQueries.includes(sq)) rewrittenQueries.push(sq);
      }
    }

    const hasNonAscii = /[^\x00-\x7F]/.test(trimmed);
    const language = hasNonAscii ? 'multilingual' : 'en';

    return {
      originalQuery: rawQuery,
      normalizedQuery,
      correctedQuery: hadTypoCorrection ? normalizedQuery : null,
      coreTokens,
      exactPhrases,
      siteFilters,
      excludeDomains,
      excludedTerms,
      technicalTokens,
      isExactMatchQuery,
      rewrittenQueries: Array.from(new Set(rewrittenQueries.filter(Boolean))).slice(0, 4),
      expandedTerms: expandedTerms.slice(0, 6),
      intent,
      recommendedMode,
      isComplexResearch,
      researchSubIntent: researchSubIntent ?? undefined,
      subquestions,
      entities: entities.slice(0, 8),
      temporalIntent: {
        hasTemporalConstraint: Boolean(timeHint || yearMatches.length > 0),
        timeHint,
        yearMentions: yearMatches
      },
      language,
      usedLlm: false
    };
  }

  public async understand(
    rawQuery: string,
    explicitMode?: SearchMode,
    useLlmEnhancement = false
  ): Promise<SearchQueryUnderstanding> {
    const base = this.analyzeDeterministic(rawQuery, explicitMode);
    if (!useLlmEnhancement || !this.aiOrchestrator || !this.aiOrchestrator.isConfigured()) {
      return base;
    }

    try {
      const resp = await this.aiOrchestrator.generate({
        tier: 'fast',
        systemInstruction:
          'You rewrite search queries for retrieval. Never invent URLs. Return concise JSON query rewrites and extracted entities.',
        messages: [
          {
            role: 'user',
            parts: [{ text: `Query: ${rawQuery}\nIntent hint: ${base.intent}` }]
          }
        ],
        responseSchema: {
          type: 'object',
          properties: {
            rewrittenQueries: { type: 'array', items: { type: 'string' } },
            entities: { type: 'array', items: { type: 'string' } }
          },
          required: ['rewrittenQueries', 'entities']
        },
        maxOutputTokens: 250,
        temperature: 0.1
      });
      const parsed = JSON.parse(resp.text) as { rewrittenQueries?: string[]; entities?: string[] };
      return {
        ...base,
        rewrittenQueries: Array.from(
          new Set([...base.rewrittenQueries, ...(parsed.rewrittenQueries ?? []).slice(0, 2)])
        ).slice(0, 4),
        entities: Array.from(new Set([...base.entities, ...(parsed.entities ?? [])])).slice(0, 10),
        usedLlm: true
      };
    } catch {
      return base;
    }
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { classifyResearchIntent, ResearchStateTracker } from '../../src/main/agent/research-state';
import { RESEARCH_EVAL_CATEGORIES, generatePhase6Research100 } from '../../src/main/agent/evaluation/haya-phase6-research';
import { generatePhase5Autonomy100 } from '../../src/main/agent/evaluation/haya-phase5-autonomy';
import { generatePhase4Holdout100 } from '../../src/main/agent/evaluation/haya-phase4-holdout';
import { generateHaya1000Benchmark } from '../../src/main/agent/evaluation/haya-1000-benchmark';
import { ToolRegistry } from '../../src/main/agent/tool-registry';
import { registerAllBrowserTools } from '../../src/main/agent/tools/browser-tools';

function sha(s: string): string {
  return createHash('sha256').update(s.trim().toLowerCase()).digest('hex');
}

describe('HAYA Phase 6 — ResearchStateTracker & Citation Verification', () => {
  it('classifies research/comparison intent without over-triggering on direct questions', () => {
    const direct = classifyResearchIntent('What is the time complexity of binary search?');
    expect(direct.requiresResearch).toBe(false);
    expect(direct.requiresComparison).toBe(false);

    const compare = classifyResearchIntent('Compare OAuth 2.0 and Passkeys across my open browser tabs.');
    expect(compare.requiresResearch).toBe(true);
    expect(compare.requiresComparison).toBe(true);
    expect(compare.minSourcesRequired).toBe(2);
  });

  it('prevents premature completion until compare_tabs or multiple sources are read, and catches fabricated URLs', () => {
    const tracker = new ResearchStateTracker('Compare SQLite and DuckDB across my open tabs');
    expect(tracker.requiresMoreEvidence().needed).toBe(true);
    expect(tracker.requiresMoreEvidence().suggestedTools).toContain('compare_tabs');

    tracker.recordToolOutcome('compare_tabs', {
      comparedTabs: [
        { tabId: 't1', url: 'https://sqlite.org/bench', title: 'SQLite', excerpt: '4.2 ms' },
        { tabId: 't2', url: 'https://duckdb.org/bench', title: 'DuckDB', excerpt: '1.8 ms' }
      ]
    });

    expect(tracker.requiresMoreEvidence().needed).toBe(false);
    expect(tracker.isComparisonDone()).toBe(true);
    expect(tracker.getReadSources()).toHaveLength(2);

    const grounded = tracker.verifyCitations('See https://sqlite.org/bench and https://duckdb.org/bench.');
    expect(grounded.allGrounded).toBe(true);
    expect(grounded.unverifiedUrls).toEqual([]);

    const ungrounded = tracker.verifyCitations('See https://sqlite.org/bench and https://fake-invented.invalid/doc.');
    expect(ungrounded.allGrounded).toBe(false);
    expect(ungrounded.unverifiedUrls).toEqual(['https://fake-invented.invalid/doc']);
  });
});

describe('HAYA Phase 6 — Auto-Discovering compare_tabs Tool', () => {
  it('discovers open tabs automatically when tabIds is omitted and sets contentScope', async () => {
    const registry = new ToolRegistry({} as any, {} as any);
    registerAllBrowserTools(registry);

    const ctx = {
      tabId: 't1',
      tabManager: {
        getAllTabs: vi.fn().mockReturnValue([{ id: 't1' }, { id: 't2' }]),
        getWebContents: vi.fn((id: string) => ({ id }))
      },
      perception: {
        capture: vi.fn(async (id: string) => ({
          url: `https://tab-${id}.example`,
          title: `Title ${id}`,
          headings: ['H1'],
          mainText: `Body of ${id}`
        }))
      }
    } as any;

    const tool = registry.get('compare_tabs')!;
    const res = await tool.execute({}, ctx);
    expect(res.success).toBe(true);
    const data = res.data as any;
    expect(data.totalOpenTabs).toBe(2);
    expect(data.comparedCount).toBe(2);
    expect(data.comparedTabs[0].contentScope).toBe('full_page_excerpt');
  });
});

describe('HAYA Phase 6 — 100-Scenario Independent Research Benchmark', () => {
  const scenarios = generatePhase6Research100();

  it('contains 100 unique scenarios (10 per category across all 10 categories)', () => {
    expect(scenarios).toHaveLength(100);
    const ids = new Set(scenarios.map((s) => s.id));
    expect(ids.size).toBe(100);
    for (const c of RESEARCH_EVAL_CATEGORIES) {
      expect(scenarios.filter((s) => s.category === c)).toHaveLength(10);
    }
  });

  it('has zero contamination against train.jsonl and Phases 3, 4, and 5 suites', () => {
    const trainPath = path.join(process.cwd(), 'training/haya-agent/data/train.jsonl');
    const trainPrompts = fs.existsSync(trainPath)
      ? fs.readFileSync(trainPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).messages?.[1]?.content ?? '')
      : [];

    const existing = new Set([
      ...trainPrompts.map(sha),
      ...generateHaya1000Benchmark().map((s) => sha(s.prompt)),
      ...generatePhase4Holdout100().map((s) => sha(s.prompt)),
      ...generatePhase5Autonomy100().map((s) => sha(s.prompt))
    ]);

    expect(scenarios.filter((s) => existing.has(sha(s.prompt)))).toHaveLength(0);
  });
});

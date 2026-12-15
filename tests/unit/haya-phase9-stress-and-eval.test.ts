import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { ResearchStateTracker } from '../../src/main/agent/research-state';
import { PHASE9_CATEGORIES, generatePhase9Research150 } from '../../src/main/agent/evaluation/haya-phase9-research';
import { generatePhase8Research150 } from '../../src/main/agent/evaluation/haya-phase8-research';
import { generatePhase7Research150, normalizePromptText } from '../../src/main/agent/evaluation/haya-phase7-research';
import { generatePhase6Research100 } from '../../src/main/agent/evaluation/haya-phase6-research';
import { generatePhase5Autonomy100 } from '../../src/main/agent/evaluation/haya-phase5-autonomy';
import { generatePhase4Holdout100 } from '../../src/main/agent/evaluation/haya-phase4-holdout';
import { generateHaya1000Benchmark } from '../../src/main/agent/evaluation/haya-1000-benchmark';

function sha(s: string): string {
  return createHash('sha256').update(s.trim().toLowerCase()).digest('hex');
}

describe('HAYA Phase 9 — Adversarial Verifier Stress Checks', () => {
  it('resolves numbered [1] citations without treating [1] as a claim number', () => {
    const tracker = new ResearchStateTracker('Verify WAL');
    tracker.addInlineSource({
      url: 'https://sqlite.org/wal.html',
      title: 'WAL',
      contentScope: 'full_page',
      evidenceText: 'SQLite WAL mode allows concurrent readers while a writer appends.',
      read: true
    });
    const res = tracker.verifyClaimsSemantically('SQLite WAL mode allows concurrent readers while a writer appends [1].');
    expect(res.claims).toHaveLength(1);
    expect(res.claims[0].support).toBe('Supported');
    expect(res.claims[0].sourceUrl).toBe('https://sqlite.org/wal.html');
  });

  it('detects polarity inversion (allows vs forbids) and unsupported multiplier extrapolation (10x)', () => {
    const t1 = new ResearchStateTracker('TLS check');
    t1.addInlineSource({
      url: 'https://rfc.example/9110',
      title: 'RFC',
      contentScope: 'full_page',
      evidenceText: 'TLS 1.3 forbids 0-RTT for non-idempotent POST requests.',
      read: true
    });
    const r1 = t1.verifyClaimsSemantically('TLS 1.3 allows 0-RTT for all POST requests (https://rfc.example/9110).');
    expect(r1.claims[0].support).toBe('Contradicted');

    const t2 = new ResearchStateTracker('Throughput check');
    t2.addInlineSource({
      url: 'https://bench.example/lat',
      title: 'Bench',
      contentScope: 'full_page',
      evidenceText: 'Latency dropped in production after caching.',
      read: true
    });
    const r2 = t2.verifyClaimsSemantically('Latency dropped so throughput increased 10x in production (https://bench.example/lat).');
    expect(r2.claims[0].support).toBe('Unsupported');
  });
});

describe('HAYA Phase 9 — 150-Scenario 15-Category Suite', () => {
  const scenarios = generatePhase9Research150();

  it('generates 150 unique scenarios (10 per category across all 15 categories) with zero overlap', () => {
    expect(scenarios).toHaveLength(150);
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(150);
    for (const c of PHASE9_CATEGORIES) {
      expect(scenarios.filter((s) => s.category === c)).toHaveLength(10);
    }

    const trainPath = path.join(process.cwd(), 'training/haya-agent/data/train.jsonl');
    const trainPrompts = fs.existsSync(trainPath)
      ? fs.readFileSync(trainPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).messages?.[1]?.content ?? '')
      : [];

    const prior = [
      ...trainPrompts,
      ...generateHaya1000Benchmark().map((s) => s.prompt),
      ...generatePhase4Holdout100().map((s) => s.prompt),
      ...generatePhase5Autonomy100().map((s) => s.prompt),
      ...generatePhase6Research100().map((s) => s.prompt),
      ...generatePhase7Research150().map((s) => s.prompt),
      ...generatePhase8Research150().map((s) => s.prompt)
    ];

    const exactSet = new Set(prior.map(sha));
    const normSet = new Set(prior.map(normalizePromptText));
    expect(scenarios.filter((s) => exactSet.has(sha(s.prompt)))).toHaveLength(0);
    expect(scenarios.filter((s) => normSet.has(normalizePromptText(s.prompt)))).toHaveLength(0);
  });
});

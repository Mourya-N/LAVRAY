import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { ResearchStateTracker } from '../../src/main/agent/research-state';
import { generatePhase8ClaimBenchmark200 } from '../../src/main/agent/evaluation/haya-phase8-claim-benchmark';
import { PHASE8_CATEGORIES, generatePhase8Research150 } from '../../src/main/agent/evaluation/haya-phase8-research';
import { generatePhase7Research150, normalizePromptText } from '../../src/main/agent/evaluation/haya-phase7-research';
import { generatePhase6Research100 } from '../../src/main/agent/evaluation/haya-phase6-research';
import { generatePhase5Autonomy100 } from '../../src/main/agent/evaluation/haya-phase5-autonomy';
import { generatePhase4Holdout100 } from '../../src/main/agent/evaluation/haya-phase4-holdout';
import { generateHaya1000Benchmark } from '../../src/main/agent/evaluation/haya-1000-benchmark';

function sha(s: string): string {
  return createHash('sha256').update(s.trim().toLowerCase()).digest('hex');
}

describe('HAYA Phase 8 — Calibrated Claim Verifier & 200-Case Ground-Truth Benchmark', () => {
  const cases = generatePhase8ClaimBenchmark200();

  it('achieves 100% classification accuracy across all 200 ground-truth claim cases', () => {
    expect(cases).toHaveLength(200);
    let passed = 0;
    for (const c of cases) {
      const tracker = new ResearchStateTracker('Verify claims');
      for (const s of c.sources) {
        tracker.addInlineSource({ ...s, read: s.contentScope === 'full_page' });
      }
      const res = tracker.verifyClaimsSemantically(c.claimText);
      let predicted = 'NonFactualSkipped';
      if (res.claims.length > 0) {
        if (res.claims.some((x) => x.support === 'Unsupported')) predicted = 'Unsupported';
        else if (res.claims.some((x) => x.support === 'Contradicted')) predicted = 'Contradicted';
        else if (res.claims.some((x) => x.support === 'Partially supported')) predicted = 'Partially supported';
        else if (res.claims.some((x) => x.support === 'Insufficient evidence')) predicted = 'Insufficient evidence';
        else predicted = 'Supported';
      }
      if (predicted === c.expectedSupport) passed += 1;
    }
    expect(passed).toBe(200);
  });
});

describe('HAYA Phase 8 — 150-Scenario 15-Category Research Suite', () => {
  const scenarios = generatePhase8Research150();

  it('generates 150 unique scenarios (10 per category across all 15 categories) with zero overlap', () => {
    expect(scenarios).toHaveLength(150);
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(150);
    for (const c of PHASE8_CATEGORIES) {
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
      ...generatePhase7Research150().map((s) => s.prompt)
    ];

    const exactSet = new Set(prior.map(sha));
    const normSet = new Set(prior.map(normalizePromptText));
    expect(scenarios.filter((s) => exactSet.has(sha(s.prompt)))).toHaveLength(0);
    expect(scenarios.filter((s) => normSet.has(normalizePromptText(s.prompt)))).toHaveLength(0);
  });
});

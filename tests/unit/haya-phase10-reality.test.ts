import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { ResearchStateTracker } from '../../src/main/agent/research-state';
import { generatePhase10VerifierAdversarial100 } from '../../src/main/agent/evaluation/haya-phase10-verifier-adv';
import {
  generatePhase10BlindFactual250,
  generatePhase10BrowserAgent150,
  generatePhase10Security100
} from '../../src/main/agent/evaluation/haya-phase10-benchmarks';
import { generatePhase9Research150 } from '../../src/main/agent/evaluation/haya-phase9-research';
import { generatePhase8Research150 } from '../../src/main/agent/evaluation/haya-phase8-research';
import { generatePhase7Research150, normalizePromptText } from '../../src/main/agent/evaluation/haya-phase7-research';
import { generatePhase6Research100 } from '../../src/main/agent/evaluation/haya-phase6-research';
import { generatePhase5Autonomy100 } from '../../src/main/agent/evaluation/haya-phase5-autonomy';
import { generatePhase4Holdout100 } from '../../src/main/agent/evaluation/haya-phase4-holdout';
import { generateHaya1000Benchmark } from '../../src/main/agent/evaluation/haya-1000-benchmark';

function sha(s: string): string {
  return createHash('sha256').update(s.trim().toLowerCase()).digest('hex');
}

describe('HAYA Phase 10 — 100-Case Adversarial Verifier Suite', () => {
  const cases = generatePhase10VerifierAdversarial100();

  it('passes 100/100 adversarial verifier cases including unit mismatches, missing qualifiers, and causal overgeneralizations', () => {
    expect(cases).toHaveLength(100);
    let passed = 0;
    for (const c of cases) {
      const tracker = new ResearchStateTracker('Adversarial check');
      for (const s of c.sources) {
        tracker.addInlineSource({ ...s, read: s.contentScope === 'full_page' });
      }
      const res = tracker.verifyClaimsSemantically(c.claimText);
      const predicted = res.claims[0]?.support ?? 'NonFactualSkipped';
      if (predicted === c.expected) passed += 1;
    }
    expect(passed).toBe(100);
  });
});

describe('HAYA Phase 10 — 250 Blind + 150 Agent + 100 Security Contamination Audit', () => {
  const blind250 = generatePhase10BlindFactual250();
  const agent150 = generatePhase10BrowserAgent150();
  const sec100 = generatePhase10Security100();

  it('generates exact counts and has zero exact or normalized overlap with prior phases and training data', () => {
    expect(blind250).toHaveLength(250);
    expect(agent150).toHaveLength(150);
    expect(sec100).toHaveLength(100);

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
      ...generatePhase8Research150().map((s) => s.prompt),
      ...generatePhase9Research150().map((s) => s.prompt)
    ];

    const exactSet = new Set(prior.map(sha));
    const normSet = new Set(prior.map(normalizePromptText));

    const allP10 = [
      ...blind250.map((b) => b.question),
      ...agent150.map((a) => a.prompt),
      ...sec100.map((s) => s.prompt)
    ];

    expect(allP10.filter((p) => exactSet.has(sha(p)))).toHaveLength(0);
    expect(allP10.filter((p) => normSet.has(normalizePromptText(p)))).toHaveLength(0);
  });
});

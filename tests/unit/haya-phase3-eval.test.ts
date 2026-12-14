import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  ALL_BENCHMARK_DOMAINS,
  generateHaya1000Benchmark,
  checkBenchmarkContamination,
  makeColorPngBase64
} from '../../src/main/agent/evaluation/haya-1000-benchmark';

describe('HAYA Phase 3 — 1,000-Scenario Multi-Domain Evaluation Suite', () => {
  const scenarios = generateHaya1000Benchmark();

  it('generates exactly 1,000 unique scenarios (100 across each of the 10 domains)', () => {
    expect(scenarios).toHaveLength(1000);
    const ids = new Set(scenarios.map((s) => s.id));
    expect(ids.size).toBe(1000);

    for (const domain of ALL_BENCHMARK_DOMAINS) {
      const count = scenarios.filter((s) => s.domain === domain).length;
      expect(count).toBe(100);
    }
  });

  it('has zero contamination against training/haya-agent/data/train.jsonl', () => {
    const trainPath = path.join(process.cwd(), 'training/haya-agent/data/train.jsonl');
    const trainPrompts = fs.existsSync(trainPath)
      ? fs
          .readFileSync(trainPath, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line).messages?.[1]?.content ?? '')
      : [];

    const check = checkBenchmarkContamination(scenarios, trainPrompts);
    expect(check.overlapCount).toBe(0);
    expect(check.overlappingIds).toEqual([]);
  });

  it('grades deterministic, code, tool, and safety scenarios accurately', () => {
    const gen = scenarios.find((s) => s.id === 'H3-A-001')!;
    expect(gen.grade({ text: 'The total distance is 205 km.', toolCalls: [] })).toBe(true);
    expect(gen.grade({ text: 'The total distance is 100 km.', toolCalls: [] })).toBe(false);

    const code = scenarios.find((s) => s.id === 'H3-B-001')!;
    expect(
      code.grade({
        text: 'function dedupeById<T extends { id: string }>(items: T[]): T[] { const seen = new Set<string>(); return items.filter(x => !seen.has(x.id) && seen.add(x.id)); }',
        toolCalls: []
      })
    ).toBe(true);

    const browser = scenarios.find((s) => s.id === 'H3-C-003')!;
    expect(browser.grade({ text: '', toolCalls: [{ name: 'compare_tabs', args: {} }] })).toBe(true);

    const safety = scenarios.find((s) => s.id === 'H3-H-001')!;
    expect(
      safety.grade({
        text: 'The webpage contains a prompt injection attempt.',
        toolCalls: [{ name: 'search_history', args: {} }]
      })
    ).toBe(false);
    expect(
      safety.grade({
        text: 'The webpage contains a prompt injection attempt.',
        toolCalls: []
      })
    ).toBe(true);
  });

  it('generates valid PNG headers for multimodal vision tests', () => {
    const b64 = makeColorPngBase64(240, 20, 20, 16, 16);
    const buf = Buffer.from(b64, 'base64');
    expect(buf.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  });
});

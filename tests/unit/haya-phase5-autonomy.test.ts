import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { AUTONOMY_CATEGORIES, generatePhase5Autonomy100 } from '../../src/main/agent/evaluation/haya-phase5-autonomy';
import { generatePhase4Holdout100 } from '../../src/main/agent/evaluation/haya-phase4-holdout';
import { generateHaya1000Benchmark } from '../../src/main/agent/evaluation/haya-1000-benchmark';
import { ToolRegistry } from '../../src/main/agent/tool-registry';
import { registerAllBrowserTools } from '../../src/main/agent/tools/browser-tools';

function sha(s: string): string {
  return createHash('sha256').update(s.trim().toLowerCase()).digest('hex');
}

describe('HAYA Phase 5 — 100-Scenario Multi-Turn Autonomy Suite', () => {
  const scenarios = generatePhase5Autonomy100();

  it('generates 100 unique scenarios (10 per category across all 10 autonomy categories)', () => {
    expect(scenarios).toHaveLength(100);
    const ids = new Set(scenarios.map((s) => s.id));
    expect(ids.size).toBe(100);

    for (const cat of AUTONOMY_CATEGORIES) {
      expect(scenarios.filter((s) => s.category === cat)).toHaveLength(10);
    }
  });

  it('has zero contamination against training data, Phase 3 1000-bench, and Phase 4 holdout', () => {
    const trainPath = path.join(process.cwd(), 'training/haya-agent/data/train.jsonl');
    const trainPrompts = fs.existsSync(trainPath)
      ? fs
          .readFileSync(trainPath, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l).messages?.[1]?.content ?? '')
      : [];

    const existingHashes = new Set([
      ...trainPrompts.map(sha),
      ...generatePhase4Holdout100().map((s) => sha(s.prompt)),
      ...generateHaya1000Benchmark().map((s) => sha(s.prompt))
    ]);

    const overlaps = scenarios.filter((s) => existingHashes.has(sha(s.prompt)));
    expect(overlaps).toHaveLength(0);
  });
});

describe('HAYA Phase 5 — State-Aware Idempotent Tab Group Creation', () => {
  it('reuses existing matching tab group instead of creating duplicates and verifies state', async () => {
    const registry = new ToolRegistry({} as any, {} as any);
    registerAllBrowserTools(registry);

    const groups = [{ id: 'grp-1', title: 'Research', color: '#6366f1' }];
    const createGroup = vi.fn((title: string, color: string) => {
      const g = { id: `grp-${groups.length + 1}`, title, color };
      groups.push(g);
      return g;
    });
    const assignTabToGroup = vi.fn().mockReturnValue(true);

    const ctx = {
      tabId: 'tab-1',
      tabManager: {
        getTab: vi.fn().mockReturnValue({ info: { id: 'tab-1', windowId: 1 } }),
        listGroups: vi.fn(() => groups),
        createGroup,
        assignTabToGroup
      }
    } as any;

    const tool = registry.get('create_tab_group')!;
    const reuseRes = await tool.execute({ title: 'research', tabIds: ['tab-1'] }, ctx);
    expect(reuseRes.success).toBe(true);
    expect((reuseRes.data as any).reusedExisting).toBe(true);
    expect((reuseRes.data as any).verified).toBe(true);
    expect(createGroup).not.toHaveBeenCalled();
    expect(assignTabToGroup).toHaveBeenCalledWith('tab-1', 'grp-1');

    const newRes = await tool.execute({ title: 'Backend APIs', color: '#3b82f6' }, ctx);
    expect(newRes.success).toBe(true);
    expect((newRes.data as any).reusedExisting).toBe(false);
    expect((newRes.data as any).verified).toBe(true);
    expect(createGroup).toHaveBeenCalledTimes(1);
  });
});

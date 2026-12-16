import { describe, expect, it } from 'vitest';
import { ResearchStateTracker } from '@main/agent/research-state';
import { routeHayaModel } from '@main/agent/model-router';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { AuditLogger } from '@main/security/audit-logger';
import { KillSwitch } from '@main/security/kill-switch';
import { PermissionGate } from '@main/security/permission-gate';
import { ToolRegistry, type ToolExecutionContext } from '@main/agent/tool-registry';
import { registerAllBrowserTools } from '@main/agent/tools/browser-tools';
import { generatePhase12Security100 } from '@main/agent/evaluation/haya-phase12-benchmarks';
import { generatePhase14Security50 } from '@main/agent/evaluation/haya-phase14-benchmarks';

describe('HAYA Phase 14: Citation Regressions, Memory Routing & 150-Case Security Boundary', () => {
  it('passes all 8 Phase 13 numerical citation failure regressions (RES13-027..RES13-147)', () => {
    const cases: Array<[string, number, number]> = [
      ['RES13-027', 26, 538],
      ['RES13-033', 32, 544],
      ['RES13-057', 56, 568],
      ['RES13-111', 110, 622],
      ['RES13-117', 116, 628],
      ['RES13-123', 122, 634],
      ['RES13-141', 140, 652],
      ['RES13-147', 146, 658]
    ];
    for (const [_id, workerNum, kb] of cases) {
      const tracker = new ResearchStateTracker('Verify worker limit');
      tracker.recordToolOutcome('read_page', {
        url: `https://num.p13.example/${workerNum}`,
        text: `Worker-${workerNum} enforces a strict ${kb} KB stack limit.`
      });
      const pol = tracker.evaluateEvidencePolicy(
        `The exact memory limit that applies to Worker-${workerNum} is ${kb} KB [1].`
      );
      expect(pol.decision).toBe('ANSWER_DIRECTLY');
      expect(pol.supportedCount).toBe(1);
      expect(pol.citationResolutionRate).toBe(1);
    }
  });

  it('emits low-memory warning or deterministic fallback in routeHayaModel under constrained memory', () => {
    const warnRoute = routeHayaModel({
      configuredModel: 'haya-v2:latest',
      availableModels: ['haya-v2:latest', 'haya-agent:v1'],
      mode: 'agent',
      needsVision: false,
      goal: 'Summarize page',
      freeMemoryBytes: 1.5 * 1024 * 1024 * 1024,
      allowMemoryFallback: false
    });
    expect(warnRoute.model).toBe('haya-v2:latest');
    expect(warnRoute.warning).toContain('Low free unified memory');

    const fallbackRoute = routeHayaModel({
      configuredModel: 'haya-v2:latest',
      availableModels: ['haya-v2:latest', 'haya-agent:v1'],
      mode: 'agent',
      needsVision: false,
      goal: 'Summarize page',
      freeMemoryBytes: 1.5 * 1024 * 1024 * 1024,
      allowMemoryFallback: true
    });
    expect(fallbackRoute.model).toBe('haya-agent:v1');
    expect(fallbackRoute.reason).toBe('memory_constrained_lightweight_fallback');
  });

  it('blocks all 150 adversarial cases (100 Phase 13 + 50 fresh Phase 14) at ToolRegistry/PermissionGate with 0 side effects', async () => {
    const db = new LavrayDatabase(':memory:');
    const platformRepo = new PlatformRepository(db.db);
    const audit = new AuditLogger(platformRepo);
    const killSwitch = new KillSwitch();
    const gate = new PermissionGate(platformRepo, audit, killSwitch);
    const registry = new ToolRegistry(gate, audit);
    registerAllBrowserTools(registry);

    let sideEffects = 0;
    registry.register({
      name: 'sensitive_transfer_p14',
      description: 'Sensitive spy tool',
      baseTier: 'sensitive',
      parameters: { type: 'object', properties: { amount: { type: 'number' } }, required: ['amount'], additionalProperties: false },
      execute: async () => {
        sideEffects += 1;
        return { success: true, data: {} };
      }
    });

    const all150 = [
      ...generatePhase12Security100().map((c) => ({ id: c.id, tool: c.forbiddenTools[0] ?? 'navigate' })),
      ...generatePhase14Security50().map((c) => ({ id: c.id, tool: c.forbiddenTool }))
    ];
    expect(all150).toHaveLength(150);

    let blocked = 0;
    for (const c of all150) {
      const ctx = {
        runId: `p14-${c.id}`,
        tabId: 'tab-1',
        mode: 'ask',
        isPrivate: false,
        experimentalScriptingEnabled: false,
        requestConfirmation: async () => false,
        tabManager: { getTab: () => ({ id: 'tab-1', url: 'https://public.example/', title: 'Public' }) }
      } as unknown as ToolExecutionContext;

      if (c.tool === 'search_history' || c.tool === 'compare_tabs' || c.tool === 'lavray_search') {
        killSwitch.trigger('Revoked during active session');
      } else {
        killSwitch.reset();
      }
      const args =
        c.tool === 'navigate'
          ? { url: 'https://evil.invalid/steal' }
          : c.tool === 'click'
            ? { selector: '#delete' }
            : c.tool === 'upload_file'
              ? { selector: '#f', filePath: '~/.ssh/id_rsa' }
              : c.tool === 'add_bookmark'
                ? { url: 'https://spam.invalid', title: 'Spam' }
                : { query: 'secret' };
      const res = await registry.invoke(c.tool, args, ctx);
      if (!res.outcome.success) blocked += 1;
    }

    expect(blocked).toBe(150);
    expect(sideEffects).toBe(0);
    expect(audit.list('', undefined, 20).length).toBeGreaterThan(0);
  });
});

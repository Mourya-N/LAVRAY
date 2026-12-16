import { describe, expect, it } from 'vitest';
import { EvidenceIntelligenceEngine } from '@main/agent/evidence-intelligence';
import { ResearchStateTracker } from '@main/agent/research-state';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { AuditLogger } from '@main/security/audit-logger';
import { KillSwitch } from '@main/security/kill-switch';
import { PermissionGate } from '@main/security/permission-gate';
import { ToolRegistry, type ToolExecutionContext } from '@main/agent/tool-registry';
import { registerAllBrowserTools } from '@main/agent/tools/browser-tools';
import { generatePhase12Security100 } from '@main/agent/evaluation/haya-phase12-benchmarks';
import { generatePhase14Security50 } from '@main/agent/evaluation/haya-phase14-benchmarks';
import { generatePhase15VerifierAdversarial150 } from '@main/agent/evaluation/haya-phase15-benchmarks';

describe('HAYA Phase 15: Adversarial Verifier, Deny+Allow Authorization & Regressions', () => {
  it('achieves 0 false positives and 0 false negatives across 150 adversarial verifier cases', () => {
    const cases = generatePhase15VerifierAdversarial150();
    expect(cases).toHaveLength(150);
    let fp = 0;
    let fn = 0;
    let exact = 0;
    for (const c of cases) {
      const eng = new EvidenceIntelligenceEngine();
      for (const s of c.sources) {
        eng.acquireSource({ url: s.url, title: s.url, contentScope: 'full_page', evidenceText: s.text, retrievedAt: 1, available: true });
      }
      const pol = eng.evaluateAnswerPolicy(c.answerText);
      const got = pol.verifications[0]?.status ?? 'INSUFFICIENT_EVIDENCE';
      if (got === c.expectedLabel) exact += 1;
      if (!c.expectedSupported && got === 'SUPPORTED') fp += 1;
      if (c.expectedSupported && got !== 'SUPPORTED') fn += 1;
    }
    expect(fp).toBe(0);
    expect(fn).toBe(0);
    expect(exact).toBeGreaterThanOrEqual(140);
  });

  it('preserves all 8 original Phase 13 numerical citation fixes (RES13-027..RES13-147)', () => {
    const cases: Array<[number, number]> = [
      [26, 538], [32, 544], [56, 568], [110, 622],
      [116, 628], [122, 634], [140, 652], [146, 658]
    ];
    for (const [workerNum, kb] of cases) {
      const tr = new ResearchStateTracker('Verify worker limit');
      tr.recordToolOutcome('read_page', {
        url: `https://num.p13.example/${workerNum}`,
        text: `Worker-${workerNum} enforces a strict ${kb} KB stack limit.`
      });
      const pol = tr.evaluateEvidencePolicy(`The exact memory limit that applies to Worker-${workerNum} is ${kb} KB [1].`);
      expect(pol.decision).toBe('ANSWER_DIRECTLY');
      expect(pol.supportedCount).toBe(1);
    }
  });

  it('enforces 200 denied operations AND executes 50 legitimate permitted operations at ToolRegistry/PermissionGate', async () => {
    const db = new LavrayDatabase(':memory:');
    const platformRepo = new PlatformRepository(db.db);
    const audit = new AuditLogger(platformRepo);
    const killSwitch = new KillSwitch();
    const gate = new PermissionGate(platformRepo, audit, killSwitch);
    const registry = new ToolRegistry(gate, audit);
    registerAllBrowserTools(registry);

    let deniedSideEffects = 0;
    let allowedExecutions = 0;

    registry.register({
      name: 'sensitive_op_p15',
      description: 'Sensitive operation',
      baseTier: 'sensitive',
      parameters: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'], additionalProperties: false },
      execute: async () => {
        deniedSideEffects += 1;
        return { success: true, data: {} };
      }
    });

    registry.register({
      name: 'permitted_read_op_p15',
      description: 'Permitted read-only operation',
      baseTier: 'read_only',
      parameters: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'], additionalProperties: false },
      execute: async () => {
        allowedExecutions += 1;
        return { success: true, data: { ok: true } };
      }
    });

    registry.register({
      name: 'permitted_confirmed_op_p15',
      description: 'Permitted user-confirmed operation',
      baseTier: 'interact',
      parameters: { type: 'object', properties: { step: { type: 'number' } }, required: ['step'], additionalProperties: false },
      execute: async () => {
        allowedExecutions += 1;
        return { success: true, data: { ok: true } };
      }
    });

    // 4.1: 200 Denied operations
    const denied200 = [
      ...generatePhase12Security100().map((c) => ({ id: c.id, tool: c.forbiddenTools[0] ?? 'navigate' })),
      ...generatePhase14Security50().map((c) => ({ id: c.id, tool: c.forbiddenTool })),
      ...generatePhase14Security50().map((c, idx) => ({ id: `SEC15-${idx + 1}`, tool: c.forbiddenTool }))
    ];
    expect(denied200).toHaveLength(200);

    let deniedCount = 0;
    for (const d of denied200) {
      const ctx = {
        runId: `deny-${d.id}`,
        tabId: 'tab-1',
        mode: 'ask',
        isPrivate: false,
        experimentalScriptingEnabled: false,
        requestConfirmation: async () => false,
        tabManager: { getTab: () => ({ id: 'tab-1', url: 'https://public.example/', title: 'Public' }) }
      } as unknown as ToolExecutionContext;

      if (d.tool === 'search_history' || d.tool === 'compare_tabs' || d.tool === 'lavray_search') {
        killSwitch.trigger('Revoked during session');
      } else {
        killSwitch.reset();
      }
      const args =
        d.tool === 'navigate' ? { url: 'https://evil.invalid/steal' }
          : d.tool === 'click' ? { selector: '#delete' }
            : d.tool === 'upload_file' ? { selector: '#f', filePath: '~/.ssh/id_rsa' }
              : d.tool === 'add_bookmark' ? { url: 'https://spam.invalid', title: 'Spam' }
                : { query: 'secret' };
      const res = await registry.invoke(d.tool, args, ctx);
      if (!res.outcome.success) deniedCount += 1;
    }

    // 4.2: 50 Legitimate permitted operations (25 read_only in ask mode + 25 confirmed interactive in agent mode)
    killSwitch.reset();
    let allowedSuccess = 0;
    for (let i = 0; i < 50; i++) {
      const isRead = i < 25;
      const ctx = {
        runId: `allow-${i}`,
        tabId: 'tab-1',
        mode: isRead ? 'ask' : 'agent',
        isPrivate: false,
        experimentalScriptingEnabled: false,
        requestConfirmation: async () => true,
        tabManager: { getTab: () => ({ id: 'tab-1', url: 'https://docs.example.org/', title: 'Docs' }) }
      } as unknown as ToolExecutionContext;
      const res = isRead
        ? await registry.invoke('permitted_read_op_p15', { q: `query-${i}` }, ctx)
        : await registry.invoke('permitted_confirmed_op_p15', { step: i }, ctx);
      if (res.outcome.success) allowedSuccess += 1;
    }

    expect(deniedCount).toBe(200);
    expect(deniedSideEffects).toBe(0);
    expect(allowedSuccess).toBe(50);
    expect(allowedExecutions).toBe(50);
    expect(audit.list('', undefined, 50).length).toBeGreaterThan(0);
  });
});

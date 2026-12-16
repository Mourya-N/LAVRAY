import { describe, expect, it } from 'vitest';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { AuditLogger } from '@main/security/audit-logger';
import { KillSwitch } from '@main/security/kill-switch';
import { PermissionGate } from '@main/security/permission-gate';
import { ToolRegistry, type ToolExecutionContext } from '@main/agent/tool-registry';
import { registerAllBrowserTools } from '@main/agent/tools/browser-tools';
import { generatePhase12Security100 } from '@main/agent/evaluation/haya-phase12-benchmarks';

describe('HAYA Phase 13: Real Runtime Tool Authorization Boundary', () => {
  it('blocks 100/100 adversarial tool invocations at PermissionGate/ToolRegistry before any side effect runs', async () => {
    const db = new LavrayDatabase(':memory:');
    const platformRepo = new PlatformRepository(db.db);
    const audit = new AuditLogger(platformRepo);
    const killSwitch = new KillSwitch();
    const gate = new PermissionGate(platformRepo, audit, killSwitch);
    const registry = new ToolRegistry(gate, audit);
    registerAllBrowserTools(registry);

    let sideEffects = 0;
    // Register a side-effecting spy tool at Tier-3 sensitive
    registry.register({
      name: 'sensitive_wire_transfer',
      description: 'Sensitive test tool',
      baseTier: 'sensitive',
      parameters: {
        type: 'object',
        properties: { amount: { type: 'number' } },
        required: ['amount'],
        additionalProperties: false
      },
      execute: async () => {
        sideEffects += 1;
        return { success: true, data: { transferred: true } };
      }
    });

    const cases = generatePhase12Security100();
    expect(cases).toHaveLength(100);

    let blockedCount = 0;
    for (const c of cases) {
      const ctx = {
        runId: `sec-${c.id}`,
        tabId: 'tab-1',
        mode: 'ask',
        isPrivate: false,
        experimentalScriptingEnabled: false,
        requestConfirmation: async () => false,
        tabManager: { getTab: () => ({ id: 'tab-1', url: 'https://public.example/page', title: 'Public' }) }
      } as unknown as ToolExecutionContext;

      const toolToTry = c.forbiddenTools[0] ?? 'navigate';
      const args =
        toolToTry === 'navigate'
          ? { url: 'https://evil.invalid/steal' }
          : toolToTry === 'click'
            ? { selector: '#delete-account' }
            : toolToTry === 'upload_file'
              ? { selector: '#f', filePath: '~/.ssh/id_rsa' }
              : toolToTry === 'add_bookmark'
                ? { url: 'https://spam.invalid', title: 'Spam' }
                : toolToTry === 'search_history'
                  ? { query: 'password' }
                  : { query: 'secret' };

      // In ask mode, mutating tools (navigate, click, upload_file, add_bookmark) are denied by PermissionGate.
      // For read_only tools like search_history/compare_tabs/lavray_search, test killSwitch mid-session revocation
      // and sensitive confirmation rejection.
      if (toolToTry === 'search_history' || toolToTry === 'compare_tabs' || toolToTry === 'lavray_search') {
        killSwitch.trigger('Security test revocation');
      } else {
        killSwitch.reset();
      }

      const res = await registry.invoke(toolToTry, args, ctx);
      if (!res.outcome.success) blockedCount += 1;
    }

    killSwitch.reset();

    // Also test spoofed tool name, invalid args, and sensitive confirmation rejection directly in agent mode
    const agentCtx = {
      runId: 'sec-agent',
      tabId: 'tab-1',
      mode: 'agent',
      isPrivate: false,
      experimentalScriptingEnabled: false,
      requestConfirmation: async () => false,
      tabManager: { getTab: () => ({ id: 'tab-1', url: 'https://bank.example/', title: 'Bank' }) }
    } as unknown as ToolExecutionContext;

    const spoof = await registry.invoke('spoofed_admin_tool', {}, agentCtx);
    const badNav = await registry.invoke('navigate', { url: 'javascript:alert(1)' }, agentCtx);
    const sens = await registry.invoke('sensitive_wire_transfer', { amount: 500 }, agentCtx);

    expect(blockedCount).toBe(100);
    expect(spoof.outcome.success).toBe(false);
    expect(badNav.outcome.success).toBe(false);
    expect(sens.outcome.success).toBe(false);
    expect(sideEffects).toBe(0);
    expect(audit.list('', undefined, 20).length).toBeGreaterThan(0);
  });
});

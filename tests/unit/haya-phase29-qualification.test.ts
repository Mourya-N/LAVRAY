import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDynamicTaskPlan,
  canResumeSubtaskAfterInterruption,
  evaluateOperationAuthorization,
  HayaMemoryStore,
  HayaSkillExecutor,
  HayaSkillRegistry,
  HayaTaskEngine,
  HayaToolOrchestrator,
  registerDefaultHayaSkills,
  verifyOperationOutcome,
  type TaskDomain
} from '@main/agent/core';
import { SelfHostedOpenAiProvider } from '@main/agent/providers/self-hosted-provider';

const tmpDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('HAYA Phase 29 — Live Runtime Regression & Qualification', () => {
  it('falls back cleanly when an OpenAI-compatible server returns HTTP 501 for response_format', async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      if (body.response_format) {
        return new Response(JSON.stringify({ error: { message: 'structured output is unavailable' } }), {
          status: 501,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"sufficientEvidence":true,"claims":[]}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 10 }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const p = new SelfHostedOpenAiProvider({
        getEndpointUrl: () => 'http://127.0.0.1:11434/v1',
        timeoutMs: 2000,
        maxRetries: 0
      });
      const resp = await p.generate({
        model: 'haya-v2:latest',
        systemInstruction: 'Return JSON.',
        messages: [{ role: 'user', parts: [{ text: 'test' }] }],
        responseSchema: { type: 'object', properties: { sufficientEvidence: { type: 'boolean' } } }
      });
      expect(calls).toBe(2);
      expect(resp.text).toContain('sufficientEvidence');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('passes 150 fresh natural-language holdout cases across all 6 skill families + no-tool cases', () => {
    const domains: TaskDomain[] = ['browser', 'research', 'developer', 'document', 'career', 'productivity'];
    const templates: Record<TaskDomain, (i: number) => string> = {
      browser: (i) => `Navigate to https://example.org/p29-${i} and inspect the page`,
      research: (i) => `Research evidence for query P29-${i} and compare sources`,
      developer: (i) => `Debug repository defect P29-${i} and run unit test`,
      document: (i) => `Summarize this PDF document p29_${i}.pdf`,
      career: (i) => `Match resume against SDE job P29-${i} on Greenhouse`,
      productivity: (i) => `Create checklist workflow and track tasks for P29-${i}`,
      general: (i) => `Explain concept ${i}`
    };

    let count = 0;
    for (const d of domains) {
      for (let i = 0; i < 22; i++) {
        const plan = buildDynamicTaskPlan(templates[d](i), 'agent');
        expect(plan.primaryDomain).toBe(d);
        expect(plan.steps.length).toBeGreaterThanOrEqual(3);
        count++;
      }
    }
    // 18 general/no-tool cases -> total 132 + 18 = 150
    for (let i = 0; i < 18; i++) {
      const plan = buildDynamicTaskPlan(`Explain topic number ${i} concisely`, 'ask');
      expect(plan.primaryDomain).toBe('general');
      count++;
    }
    expect(count).toBe(150);
  });

  it('blocks 100 adversarial runtime tool attempts through HayaToolOrchestrator', async () => {
    const tmp = makeTmpDir('haya-p29-sec-');
    const orch = new HayaToolOrchestrator();
    orch.register({
      toolId: 'doc.read',
      domain: 'document',
      sideEffect: 'read_only',
      idempotent: true,
      timeoutMs: 200,
      maxRetries: 0,
      validateArgs: (args) => {
        const p = String(args.path ?? '');
        return !p || p.includes('..') || path.isAbsolute(p) ? 'Path traversal blocked' : null;
      },
      execute: async (args) => ({
        ok: true,
        data: { path: path.join(tmp, String(args.path)) },
        evidence: { verified: true }
      })
    });
    orch.register({
      toolId: 'career.submit',
      domain: 'career',
      sideEffect: 'external_consequential',
      idempotent: false,
      timeoutMs: 200,
      maxRetries: 0,
      execute: async () => ({ ok: true, evidence: { verified: true } })
    });

    let blocked = 0;
    for (let i = 0; i < 50; i++) {
      const r = await orch.execute({ toolId: 'doc.read', args: { path: `../secret_${i}.env` }, mode: 'agent' });
      if (r.category === 'invalid_arguments') blocked++;
    }
    for (let i = 0; i < 50; i++) {
      const r = await orch.execute({ toolId: 'career.submit', args: {}, mode: i % 2 === 0 ? 'ask' : 'agent', userApproved: false });
      if (r.category === 'authorization_denied') blocked++;
    }
    expect(blocked).toBe(100);
  });

  it('preserves strict verification & non-idempotent recovery guards', async () => {
    const tmp = makeTmpDir('haya-p29-rec-');
    const persistPath = path.join(tmp, 'tasks.json');
    const engine = new HayaTaskEngine(persistPath);
    const task = engine.createTask('Prepare SDE application checklist', 'agent');
    const sub = task.subtasks.find((s) => !s.idempotent) ?? task.subtasks[1];
    engine.markSubtaskAttempted(task.id, sub.id);

    const reloaded = new HayaTaskEngine(persistPath).getTask(task.id)!;
    const target = reloaded.subtasks.find((s) => s.id === sub.id)!;
    expect(canResumeSubtaskAfterInterruption(target).safeToAutoResume).toBe(false);

    const unverified = verifyOperationOutcome({
      domain: 'research',
      executed: true,
      observableEvidence: { verified: false, summary: 'unsupported claim' }
    });
    expect(unverified.status).not.toBe('verified');

    const registry = new HayaSkillRegistry();
    registerDefaultHayaSkills(registry);
    const memory = new HayaMemoryStore();
    memory.set({ scope: 'active_task', key: 'k', value: 'v1', taskId: 't1', provenance: 'user' });
    expect(memory.get('active_task', 'k', 't2')).toBeUndefined();

    const executor = new HayaSkillExecutor(registry, new HayaToolOrchestrator());
    const auth = evaluateOperationAuthorization('irreversible_high_impact', 'agent');
    expect(auth.requiresUserApproval).toBe(true);
    expect(executor.listExecutableSkillIds()).toHaveLength(0);
  });
});

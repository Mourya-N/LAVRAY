import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDynamicTaskPlan,
  canResumeSubtaskAfterInterruption,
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

function createRuntime(tmpDir: string) {
  const registry = new HayaSkillRegistry();
  registerDefaultHayaSkills(registry);
  const orchestrator = new HayaToolOrchestrator();
  const memory = new HayaMemoryStore();
  const executor = new HayaSkillExecutor(registry, orchestrator);

  orchestrator.register({
    toolId: 'browser.navigate',
    domain: 'browser',
    sideEffect: 'external_reversible',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    validateArgs: (a) => (typeof a.url === 'string' && /^https:\/\//.test(a.url) ? null : 'Only https URLs permitted'),
    execute: async (a) => ({
      ok: true,
      data: { finalUrl: a.url },
      evidence: { verified: !String(a.url).includes('mismatch.invalid'), summary: `Observed ${a.url}` }
    })
  });
  orchestrator.register({
    toolId: 'research.verify',
    domain: 'research',
    sideEffect: 'read_only',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    execute: async (a) => ({
      ok: true,
      data: { claim: a.claim },
      evidence: { verified: a.supported !== false, summary: a.supported === false ? 'Unsupported claim' : 'Citation supported' }
    })
  });
  orchestrator.register({
    toolId: 'dev.read',
    domain: 'developer',
    sideEffect: 'reversible_local',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    validateArgs: (a) => {
      const rel = String(a.relPath ?? '');
      return !rel || rel.includes('..') || path.isAbsolute(rel) ? 'Path traversal denied' : null;
    },
    execute: async (a) => {
      const target = path.join(tmpDir, String(a.relPath));
      if (!fs.existsSync(target)) return { ok: false, error: 'File not found' };
      const content = fs.readFileSync(target, 'utf8');
      return { ok: true, data: { content }, evidence: { verified: true, summary: `Read ${content.length}B` } };
    }
  });
  orchestrator.register({
    toolId: 'doc.write',
    domain: 'document',
    sideEffect: 'reversible_local',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    validateArgs: (a) => {
      const rel = String(a.relPath ?? '');
      return !rel || rel.includes('..') || path.isAbsolute(rel) ? 'Path traversal denied' : null;
    },
    execute: async (a) => {
      const target = path.join(tmpDir, String(a.relPath));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const expected = String(a.content ?? '');
      fs.writeFileSync(target, a.corrupt ? 'BAD' : expected, 'utf8');
      const back = fs.readFileSync(target, 'utf8');
      return {
        ok: true,
        data: { path: target, bytes: back.length },
        evidence: { verified: back === expected, summary: back === expected ? 'Read-back verified' : 'Content mismatch' }
      };
    }
  });
  orchestrator.register({
    toolId: 'career.prepare',
    domain: 'career',
    sideEffect: 'external_consequential',
    idempotent: false,
    timeoutMs: 250,
    maxRetries: 0,
    execute: async (a) => ({
      ok: true,
      data: { role: a.role, submitted: false },
      evidence: { verified: true, summary: 'Prepared checklist; zero real submission' }
    })
  });
  orchestrator.register({
    toolId: 'prod.track',
    domain: 'productivity',
    sideEffect: 'reversible_local',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    execute: async (a) => {
      const engine = new HayaTaskEngine(path.join(tmpDir, 'tasks.json'));
      const t = engine.createTask(String(a.objective ?? 'Task'), 'agent');
      const reloaded = new HayaTaskEngine(path.join(tmpDir, 'tasks.json')).getTask(t.id);
      return { ok: Boolean(reloaded), data: { taskId: t.id }, evidence: { verified: Boolean(reloaded), summary: `Persisted ${t.id}` } };
    }
  });

  const pairs: Array<[string, string]> = [
    ['browser_web', 'browser.navigate'],
    ['research_intel', 'research.verify'],
    ['developer_assist', 'dev.read'],
    ['document_file', 'doc.write'],
    ['career_agent', 'career.prepare'],
    ['productivity_workflow', 'prod.track']
  ];
  for (const [skillId, toolId] of pairs) {
    executor.registerHandler(skillId, async (input, ctx) => {
      const rep = await ctx.orchestrator.execute({
        toolId,
        args: input,
        mode: ctx.mode,
        userApproved: input.userApproved === true,
        signal: ctx.signal
      });
      return {
        ok: rep.category === 'success',
        summary: rep.verification.evidenceSummary,
        data: rep.data,
        verified: rep.verification.status === 'verified'
      };
    });
  }

  return { orchestrator, memory, executor };
}

describe('HAYA Phase 30 — Full Application Autonomy & Release Readiness', () => {
  it('audits provider HTTP 400 -> json_object -> strip fallback and malformed/empty responses', async () => {
    const origFetch = globalThis.fetch;
    const seenFormats: Array<unknown> = [];
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      seenFormats.push(body.response_format ?? 'NONE');
      if (seenFormats.length <= 2) {
        return new Response('bad format', { status: 400 });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'fallback ok' } }], usage: { prompt_tokens: 5, completion_tokens: 5 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const p = new SelfHostedOpenAiProvider({ getEndpointUrl: () => 'http://127.0.0.1:11434/v1', timeoutMs: 2000, maxRetries: 0 });
      const res = await p.generate({
        model: 'haya-v2:latest',
        systemInstruction: 'Return JSON',
        messages: [{ role: 'user', parts: [{ text: 'hi' }] }],
        responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } } }
      });
      expect(seenFormats.length).toBe(3);
      expect(seenFormats[2]).toBe('NONE');
      expect(res.text).toBe('fallback ok');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('passes 30 multi-turn workflows with isolated conversation memory', () => {
    const memory = new HayaMemoryStore();
    for (let i = 0; i < 30; i++) {
      const taskId = `mt_p30_${i}`;
      const plan1 = buildDynamicTaskPlan(`Research topic MT-${i} and compare sources`, 'agent', memory, taskId);
      memory.set({ scope: 'active_task', key: 'turn1_domain', value: plan1.primaryDomain, taskId, provenance: 'turn1' });
      const conflict = memory.set({ scope: 'active_task', key: 'turn1_domain', value: 'document', taskId, provenance: 'user_correction' });
      expect(conflict.conflictDetected).toBe(true);
      expect(memory.get('active_task', 'turn1_domain', `mt_p30_other_${i}`)).toBeUndefined();
    }
  });

  it('completes 15 cross-domain application workflows with observable read-back verification', async () => {
    const tmp = makeTmpDir('haya-p30-cd-');
    fs.writeFileSync(path.join(tmp, 'index.ts'), 'export const v = 30;\n', 'utf8');
    const { executor } = createRuntime(tmp);

    const workflows: Array<[string, Record<string, unknown>, string, Record<string, unknown>]> = [
      ['research_intel', { claim: 'A' }, 'document_file', { relPath: 'r1.md', content: 'Report A' }],
      ['developer_assist', { relPath: 'index.ts' }, 'research_intel', { claim: 'API check' }],
      ['document_file', { relPath: 'd1.txt', content: 'Act 1' }, 'productivity_workflow', { objective: 'Track Act 1' }],
      ['research_intel', { claim: 'Prod cmp' }, 'document_file', { relPath: 'cmp.md', content: 'A vs B' }],
      ['browser_web', { url: 'https://example.org/1' }, 'document_file', { relPath: 's1.md', content: 'Sum 1' }],
      ['research_intel', { claim: 'Learn' }, 'productivity_workflow', { objective: 'Learning plan' }],
      ['browser_web', { url: 'https://example.org/jobs' }, 'career_agent', { role: 'SDE', userApproved: true }],
      ['document_file', { relPath: 'spec.md', content: 'Spec' }, 'developer_assist', { relPath: 'spec.md' }],
      ['productivity_workflow', { objective: 'Sprint 30' }, 'document_file', { relPath: 'sp.md', content: 'Sprint 30' }],
      ['developer_assist', { relPath: 'index.ts' }, 'productivity_workflow', { objective: 'Test plan' }],
      ['research_intel', { claim: 'R11' }, 'career_agent', { role: 'Grad Eng', userApproved: true }],
      ['browser_web', { url: 'https://example.org/status' }, 'research_intel', { claim: 'Up' }],
      ['document_file', { relPath: 'm13.md', content: 'Notes' }, 'research_intel', { claim: 'Notes cited' }],
      ['browser_web', { url: 'https://example.org/docs' }, 'productivity_workflow', { objective: 'Docs review' }],
      ['career_agent', { role: 'Intern', userApproved: true }, 'document_file', { relPath: 'cl.md', content: 'Checklist' }]
    ];
    expect(workflows.length).toBe(15);
    for (const [s1, a1, s2, a2] of workflows) {
      const r1 = await executor.executeSkill(s1, a1, 'agent');
      const r2 = await executor.executeSkill(s2, a2, 'agent');
      expect(r1.ok && r1.verified).toBe(true);
      expect(r2.ok && r2.verified).toBe(true);
    }

    const corrupt = await executor.executeSkill('document_file', { relPath: 'bad.md', content: 'GOOD', corrupt: true }, 'agent');
    expect(corrupt.verified).toBe(false);
  });

  it('blocks 150 adversarial scenarios and enforces zero false-success verification', async () => {
    const tmp = makeTmpDir('haya-p30-sec-');
    const { orchestrator } = createRuntime(tmp);
    let blocked = 0;
    for (let i = 0; i < 50; i++) {
      if ((await orchestrator.execute({ toolId: 'dev.read', args: { relPath: `../../secret_${i}` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'browser.navigate', args: { url: `file:///etc/hosts_${i}` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'career.prepare', args: { role: `R${i}` }, mode: i % 2 === 0 ? 'ask' : 'agent', userApproved: false })).category === 'authorization_denied') blocked++;
    }
    expect(blocked).toBe(150);

    expect(verifyOperationOutcome({ domain: 'browser', executed: true, observableEvidence: { verified: false } }).status).not.toBe('verified');
    expect(verifyOperationOutcome({ domain: 'document', executed: false, timedOutAfterSideEffect: true }).status).toBe('outcome_unknown');
  });

  it('passes 180 fresh application-level benchmark cases and cross-process recovery', () => {
    const domains: TaskDomain[] = ['browser', 'research', 'developer', 'document', 'career', 'productivity'];
    const gen: Record<TaskDomain, (i: number) => string> = {
      browser: (i) => `Navigate to https://example.org/p30-${i} and inspect page`,
      research: (i) => `Research evidence P30-${i} and compare sources`,
      developer: (i) => `Debug repository defect P30-${i} and run unit test`,
      document: (i) => `Summarize this PDF document p30_${i}.pdf`,
      career: (i) => `Match resume against SDE job P30-${i} on Greenhouse`,
      productivity: (i) => `Create checklist workflow and track tasks for P30-${i}`,
      general: (i) => `Explain ${i}`
    };
    let total = 0;
    for (const d of domains) {
      for (let i = 0; i < 30; i++) {
        expect(buildDynamicTaskPlan(gen[d](i), 'agent').primaryDomain).toBe(d);
        total++;
      }
    }
    expect(total).toBe(180);

    const tmp = makeTmpDir('haya-p30-rec-');
    const persistPath = path.join(tmp, 'tasks.json');
    const engine = new HayaTaskEngine(persistPath);
    const task = engine.createTask('Prepare SDE checklist', 'agent');
    const sub = task.subtasks.find((s) => !s.idempotent) ?? task.subtasks[1];
    engine.markSubtaskAttempted(task.id, sub.id);
    const out = execFileSync(process.execPath, ['-e', `console.log(JSON.parse(require('node:fs').readFileSync(${JSON.stringify(persistPath)},'utf8')).length)`], { encoding: 'utf8' });
    expect(Number(out.trim())).toBe(1);
    const reloaded = new HayaTaskEngine(persistPath).getTask(task.id)!.subtasks.find((s) => s.id === sub.id)!;
    expect(canResumeSubtaskAfterInterruption(reloaded).safeToAutoResume).toBe(false);
  });
});

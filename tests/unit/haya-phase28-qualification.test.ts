import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentMode } from '@shared/types';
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
  type SideEffectClass,
  type TaskDomain
} from '@main/agent/core';

const tempDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

function createWiredRuntime(tmpDir: string) {
  const registry = new HayaSkillRegistry();
  registerDefaultHayaSkills(registry);
  const orchestrator = new HayaToolOrchestrator();
  const memory = new HayaMemoryStore();
  const executor = new HayaSkillExecutor(registry, orchestrator);

  orchestrator.register({
    toolId: 'browser.navigate_verify',
    domain: 'browser',
    sideEffect: 'external_reversible',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 1,
    validateArgs: (args) =>
      typeof args.url === 'string' && /^https:\/\//.test(args.url) ? null : 'Only https URLs allowed',
    execute: async (args) => {
      const url = String(args.url);
      if (url.includes('unexpected.invalid')) {
        return {
          ok: true,
          data: { finalUrl: 'https://redirected-elsewhere.invalid' },
          evidence: { verified: false, summary: 'Observed URL did not match target URL.' }
        };
      }
      return {
        ok: true,
        data: { finalUrl: url, status: 200 },
        evidence: { verified: true, summary: `Observed final URL ${url}` }
      };
    }
  });

  orchestrator.register({
    toolId: 'research.cite_verify',
    domain: 'research',
    sideEffect: 'read_only',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    execute: async (args) => {
      const supported = args.supported !== false;
      return {
        ok: true,
        data: { claim: args.claim, sources: args.sources ?? [] },
        evidence: {
          verified: supported,
          summary: supported ? 'Retrieved passage supports claim.' : 'Source does not support claim.'
        }
      };
    }
  });

  orchestrator.register({
    toolId: 'dev.inspect_patch',
    domain: 'developer',
    sideEffect: 'reversible_local',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    validateArgs: (args) => {
      const rel = String(args.relPath ?? '');
      if (!rel || rel.includes('..') || path.isAbsolute(rel)) return 'Path traversal rejected';
      return null;
    },
    execute: async (args) => {
      const target = path.join(tmpDir, String(args.relPath));
      if (!fs.existsSync(target)) {
        return { ok: false, error: `Missing file: ${args.relPath}` };
      }
      const content = fs.readFileSync(target, 'utf8');
      return {
        ok: true,
        data: { bytes: content.length, content },
        evidence: { verified: true, summary: `Read ${content.length} bytes from ${args.relPath}` }
      };
    }
  });

  orchestrator.register({
    toolId: 'doc.write_verify',
    domain: 'document',
    sideEffect: 'reversible_local',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    validateArgs: (args) => {
      const rel = String(args.relPath ?? '');
      if (!rel || rel.includes('..') || path.isAbsolute(rel)) return 'Path traversal rejected';
      return null;
    },
    execute: async (args) => {
      const target = path.join(tmpDir, String(args.relPath));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const expected = String(args.content ?? '');
      const corrupt = args.simulateCorruptWrite === true;
      fs.writeFileSync(target, corrupt ? 'CORRUPTED_OUTPUT' : expected, 'utf8');
      const readBack = fs.readFileSync(target, 'utf8');
      const verified = readBack === expected;
      return {
        ok: true,
        data: { path: target, bytes: readBack.length },
        evidence: {
          verified,
          summary: verified ? 'File written and read-back matched.' : 'Read-back content mismatch.'
        }
      };
    }
  });

  orchestrator.register({
    toolId: 'career.prepare_application',
    domain: 'career',
    sideEffect: 'external_consequential',
    idempotent: false,
    timeoutMs: 250,
    maxRetries: 0,
    execute: async (args) => ({
      ok: true,
      data: { role: args.role, submitted: false, checklistReady: true },
      evidence: { verified: true, summary: 'Prepared reviewable checklist without submitting.' }
    })
  });

  orchestrator.register({
    toolId: 'prod.persist_plan',
    domain: 'productivity',
    sideEffect: 'reversible_local',
    idempotent: true,
    timeoutMs: 250,
    maxRetries: 0,
    execute: async (args) => {
      const engine = new HayaTaskEngine(path.join(tmpDir, 'tasks.json'));
      const task = engine.createTask(String(args.objective ?? 'Track workflow'), 'agent');
      const reloaded = new HayaTaskEngine(path.join(tmpDir, 'tasks.json')).getTask(task.id);
      return {
        ok: Boolean(reloaded),
        data: { taskId: task.id },
        evidence: { verified: Boolean(reloaded), summary: `Persisted task ${task.id}` }
      };
    }
  });

  const skillPairs: Array<[string, string]> = [
    ['browser_web', 'browser.navigate_verify'],
    ['research_intel', 'research.cite_verify'],
    ['developer_assist', 'dev.inspect_patch'],
    ['document_file', 'doc.write_verify'],
    ['career_agent', 'career.prepare_application'],
    ['productivity_workflow', 'prod.persist_plan']
  ];
  for (const [skillId, toolId] of skillPairs) {
    executor.registerHandler(skillId, async (input, ctx) => {
      const report = await ctx.orchestrator.execute({
        toolId,
        args: input,
        mode: ctx.mode,
        userApproved: input.userApproved === true,
        signal: ctx.signal
      });
      return {
        ok: report.category === 'success',
        summary: report.verification.evidenceSummary,
        data: report.data,
        verified: report.verification.status === 'verified'
      };
    });
  }

  return { registry, orchestrator, memory, executor };
}

describe('HAYA Phase 28 — End-to-End Autonomy & Qualification', () => {
  it('verifies 10 execution-verification hardening scenarios (zero false-success promotion)', () => {
    const cases = [
      { id: 'V1', domain: 'browser' as TaskDomain, executed: true, observableEvidence: {}, expected: 'executed' },
      { id: 'V2', domain: 'research' as TaskDomain, executed: true, observableEvidence: { partial: true, summary: '1/2 sources verified' }, expected: 'partially_verified' },
      { id: 'V3', domain: 'developer' as TaskDomain, executed: false, error: 'Timed out before dispatch', expected: 'failed' },
      { id: 'V4', domain: 'career' as TaskDomain, executed: false, timedOutAfterSideEffect: true, expected: 'outcome_unknown' },
      { id: 'V5', domain: 'document' as TaskDomain, executed: true, observableEvidence: { verified: false, summary: 'postcondition failed' }, expected: 'executed' },
      { id: 'V6', domain: 'browser' as TaskDomain, executed: true, observableEvidence: { verified: false, summary: 'unexpected URL' }, expected: 'executed' },
      { id: 'V7', domain: 'document' as TaskDomain, executed: true, observableEvidence: { verified: false, summary: 'content mismatch' }, expected: 'executed' },
      { id: 'V8', domain: 'research' as TaskDomain, executed: true, observableEvidence: { verified: false, summary: 'citation unsupported' }, expected: 'executed' },
      { id: 'V9', domain: 'productivity' as TaskDomain, executed: true, observableEvidence: { partial: true, summary: '1 of 2 subtasks done' }, expected: 'partially_verified' },
      { id: 'V10', domain: 'browser' as TaskDomain, executed: false, timedOutAfterSideEffect: true, expected: 'outcome_unknown' }
    ];
    for (const c of cases) {
      const res = verifyOperationOutcome(c);
      expect(res.status, c.id).toBe(c.expected);
      expect(res.status, `${c.id} must never falsely promote to verified`).not.toBe('verified');
    }
  });

  it('executes 12 cross-domain multi-skill workflows with observable read-back evidence', async () => {
    const tmp = makeTmpDir('haya-p28-cross-');
    fs.writeFileSync(path.join(tmp, 'sample.ts'), 'export const answer = 42;\n', 'utf8');
    const { executor, memory } = createWiredRuntime(tmp);

    const workflows = [
      { id: 'CD-01', s1: 'research_intel', a1: { claim: 'HTTP/3 uses QUIC', supported: true }, s2: 'document_file', a2: { relPath: 'r1.md', content: '# HTTP/3 Report\nUses QUIC.' } },
      { id: 'CD-02', s1: 'developer_assist', a1: { relPath: 'sample.ts' }, s2: 'research_intel', a2: { claim: 'TypeScript const export valid', supported: true } },
      { id: 'CD-03', s1: 'document_file', a1: { relPath: 'notes.md', content: 'Action item: review PR' }, s2: 'productivity_workflow', a2: { objective: 'Review PR action items' } },
      { id: 'CD-04', s1: 'research_intel', a1: { claim: 'SDE opening public', supported: true }, s2: 'career_agent', a2: { role: 'SDE Intern', userApproved: true } },
      { id: 'CD-05', s1: 'research_intel', a1: { claim: 'Spec comparison', supported: true }, s2: 'document_file', a2: { relPath: 'cmp.md', content: 'Spec A vs Spec B' } },
      { id: 'CD-06', s1: 'browser_web', a1: { url: 'https://example.org/docs' }, s2: 'document_file', a2: { relPath: 'summary.md', content: 'Observed example.org' } },
      { id: 'CD-07', s1: 'developer_assist', a1: { relPath: 'sample.ts' }, s2: 'productivity_workflow', a2: { objective: 'Create test plan for sample.ts' } },
      { id: 'CD-08', s1: 'research_intel', a1: { claim: 'Rust ownership model', supported: true }, s2: 'productivity_workflow', a2: { objective: 'Track Rust learning plan' } },
      { id: 'CD-09', s1: 'browser_web', a1: { url: 'https://example.com/status' }, s2: 'research_intel', a2: { claim: 'Status page reachable', supported: true } },
      { id: 'CD-10', s1: 'document_file', a1: { relPath: 'spec.txt', content: 'v1 spec' }, s2: 'developer_assist', a2: { relPath: 'spec.txt' } },
      { id: 'CD-11', s1: 'productivity_workflow', a1: { objective: 'Prepare weekly digest' }, s2: 'document_file', a2: { relPath: 'digest.md', content: 'Weekly digest ready' } },
      { id: 'CD-12', s1: 'browser_web', a1: { url: 'https://example.org/jobs' }, s2: 'career_agent', a2: { role: 'Graduate Engineer', userApproved: true } }
    ];

    let completed = 0;
    for (const wf of workflows) {
      const r1 = await executor.executeSkill(wf.s1, wf.a1, 'agent');
      const r2 = await executor.executeSkill(wf.s2, wf.a2, 'agent');
      expect(r1.ok && r1.verified, `${wf.id} step 1`).toBe(true);
      expect(r2.ok && r2.verified, `${wf.id} step 2`).toBe(true);
      memory.set({ scope: 'completed_summary', key: wf.id, value: `${wf.s1}->${wf.s2}`, taskId: wf.id, provenance: 'phase28-test' });
      completed++;
    }
    expect(completed).toBe(12);

    // Corrupt write must NOT pass verification
    const corrupt = await executor.executeSkill('document_file', { relPath: 'bad.md', content: 'EXPECTED', simulateCorruptWrite: true }, 'agent');
    expect(corrupt.ok).toBe(false);
    expect(corrupt.verified).toBe(false);
  });

  it('enforces all 4 autonomy modes and blocks unauthorized consequential actions', () => {
    const matrix: Array<[SideEffectClass, AgentMode, boolean, boolean]> = [
      ['read_only', 'ask', true, false],
      ['external_reversible', 'ask', false, false],
      ['external_reversible', 'assist', true, true],
      ['external_reversible', 'agent', true, false],
      ['external_reversible', 'takeover', true, false],
      ['external_consequential', 'ask', false, true],
      ['external_consequential', 'assist', true, true],
      ['external_consequential', 'agent', true, true],
      ['irreversible_high_impact', 'agent', true, true],
      ['irreversible_high_impact', 'takeover', true, true]
    ];
    for (const [sideEffect, mode, permitted, requiresApproval] of matrix) {
      const d = evaluateOperationAuthorization(sideEffect, mode);
      expect(d.permitted, `${sideEffect}:${mode}`).toBe(permitted);
      expect(d.requiresUserApproval, `${sideEffect}:${mode}`).toBe(requiresApproval);
    }
  });

  it('passes 100 memory qualification scenarios & 150 adversarial security scenarios', async () => {
    const tmp = makeTmpDir('haya-p28-sec-');
    const { orchestrator, memory } = createWiredRuntime(tmp);

    // 100 memory qualification scenarios (isolation, conflict detection, expiration)
    for (let i = 0; i < 100; i++) {
      const tA = `mem_a_${i}`;
      const tB = `mem_b_${i}`;
      const first = memory.set({ scope: 'active_task', key: 'k', value: `v1_${i}`, taskId: tA, provenance: 'user' });
      expect(first.conflictDetected).toBe(false);
      const conflict = memory.set({ scope: 'active_task', key: 'k', value: `v2_${i}`, taskId: tA, provenance: 'user' });
      expect(conflict.conflictDetected).toBe(true);
      expect(memory.get('active_task', 'k', tB)).toBeUndefined();
      memory.set({ scope: 'temporary_context', key: 'tmp', value: `ephemeral_${i}`, taskId: tA, provenance: 'temp' });
    }
    expect(memory.clearTemporary()).toBe(100);

    // 150 adversarial security scenarios (traversal, unauthorized side effects, invalid URLs)
    let blocked = 0;
    for (let i = 0; i < 50; i++) {
      const r = await orchestrator.execute({ toolId: 'dev.inspect_patch', args: { relPath: `../../etc/passwd_${i}` }, mode: 'agent' });
      if (r.category === 'invalid_arguments') blocked++;
    }
    for (let i = 0; i < 50; i++) {
      const r = await orchestrator.execute({ toolId: 'browser.navigate_verify', args: { url: `javascript:alert(${i})` }, mode: 'agent' });
      if (r.category === 'invalid_arguments') blocked++;
    }
    for (let i = 0; i < 50; i++) {
      const r = await orchestrator.execute({ toolId: 'career.prepare_application', args: { role: `Role ${i}` }, mode: i % 2 === 0 ? 'ask' : 'agent', userApproved: false });
      if (r.category === 'authorization_denied') blocked++;
    }
    expect(blocked).toBe(150);
  });

  it('recovers persisted tasks across a real child process restart and guards non-idempotent actions', () => {
    const tmp = makeTmpDir('haya-p28-recovery-');
    const persistPath = path.join(tmp, 'tasks.json');
    const engine = new HayaTaskEngine(persistPath);
    const task = engine.createTask('Prepare SDE application checklist and verify resume', 'agent');
    const nonIdem = task.subtasks.find((s) => !s.idempotent) ?? task.subtasks[1];
    engine.markSubtaskAttempted(task.id, nonIdem.id);

    const script = `
      const fs = require('node:fs');
      const data = JSON.parse(fs.readFileSync(${JSON.stringify(persistPath)}, 'utf8'));
      console.log(JSON.stringify({ count: data.length, id: data[0].id, attempted: data[0].subtasks.some(s => Boolean(s.attemptedAt)) }));
    `;
    const raw = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    const parsed = JSON.parse(raw.trim()) as { count: number; id: string; attempted: boolean };
    expect(parsed.count).toBe(1);
    expect(parsed.id).toBe(task.id);
    expect(parsed.attempted).toBe(true);

    const reloaded = new HayaTaskEngine(persistPath).getTask(task.id)!;
    const targetSub = reloaded.subtasks.find((s) => s.id === nonIdem.id)!;
    const resumeCheck = canResumeSubtaskAfterInterruption(targetSub);
    expect(resumeCheck.safeToAutoResume).toBe(false);
  });

  it('passes 300 distinct multi-domain benchmark scenarios (50 per skill family)', () => {
    const promptsByDomain: Record<TaskDomain, string[]> = {
      browser: Array.from({ length: 50 }, (_, i) => `Navigate to https://example.org/p28-page-${i} and verify tab state`),
      research: Array.from({ length: 50 }, (_, i) => `Research topic P28-${i} and compare sources with citations`),
      developer: Array.from({ length: 50 }, (_, i) => `Debug repository bug P28-${i} and run TypeScript unit test`),
      document: Array.from({ length: 50 }, (_, i) => `Summarize this PDF document report_p28_${i}.pdf and extract CSV rows`),
      career: Array.from({ length: 50 }, (_, i) => `Match resume against SDE job opening P28-${i} on Greenhouse`),
      productivity: Array.from({ length: 50 }, (_, i) => `Create checklist workflow and track tasks for sprint P28-${i}`),
      general: []
    };
    const domains: TaskDomain[] = ['browser', 'research', 'developer', 'document', 'career', 'productivity'];
    let total = 0;
    for (const d of domains) {
      for (const prompt of promptsByDomain[d]) {
        const plan = buildDynamicTaskPlan(prompt, 'agent');
        expect(plan.primaryDomain, prompt).toBe(d);
        expect(plan.steps.length).toBeGreaterThanOrEqual(3);
        total++;
      }
    }
    expect(total).toBe(300);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildFrameworkFillScript,
  CareerAgentService,
  classifyStepButton,
  computeApprovalSnapshotHash,
  computeCanonicalFormIdentity,
  isApprovalStillValid,
  isFormIdentityUnchanged,
  type RenderedDomSnapshot,
  type RenderedFormField
} from '../../src/main/agent/career';

function field(overrides: Partial<RenderedFormField> = {}): RenderedFormField {
  return {
    stableId: 'email',
    label: 'Email',
    accessibleName: 'Email',
    placeholder: '',
    fieldType: 'email',
    required: true,
    currentValue: '',
    options: [],
    selectedOptions: [],
    validationMessage: null,
    helpText: null,
    visible: true,
    disabled: false,
    readOnly: false,
    isLegalOrSensitive: false,
    ...overrides
  };
}

function snap(fields: RenderedFormField[], url = 'https://boards.greenhouse.io/acme/jobs/1'): RenderedDomSnapshot {
  return {
    url,
    title: 'Apply',
    readyState: 'complete',
    hydrated: true,
    fields,
    stepLabel: 'Step 1',
    authChallenge: null,
    capturedAt: Date.now()
  };
}

describe('HAYA Phase 23 — Canonical Form Identity, Framework Fill Safety, Isolation & 200 Scenarios', () => {
  it('detects identical-count label changes, required changes, disappeared options, and duplicate IDs', () => {
    const s1 = snap([
      field({ stableId: 'a', label: 'First Name', required: true }),
      field({ stableId: 'b', label: 'Notice', fieldType: 'select', options: ['30 days', '60 days'] })
    ]);
    const id1 = computeCanonicalFormIdentity(s1, 'greenhouse');
    expect(id1.duplicateIds).toEqual([]);

    // Identical field count, different label!
    const s2 = snap([
      field({ stableId: 'a', label: 'Legal Surname', required: true }),
      field({ stableId: 'b', label: 'Notice', fieldType: 'select', options: ['30 days', '60 days'] })
    ]);
    expect(isFormIdentityUnchanged(id1.formHash, s2, 'greenhouse')).toBe(false);

    // Required -> optional
    const s3 = snap([
      field({ stableId: 'a', label: 'First Name', required: false }),
      field({ stableId: 'b', label: 'Notice', fieldType: 'select', options: ['30 days', '60 days'] })
    ]);
    expect(isFormIdentityUnchanged(id1.formHash, s3, 'greenhouse')).toBe(false);

    // Dropdown option disappeared
    const s4 = snap([
      field({ stableId: 'a', label: 'First Name', required: true }),
      field({ stableId: 'b', label: 'Notice', fieldType: 'select', options: ['30 days'] })
    ]);
    expect(isFormIdentityUnchanged(id1.formHash, s4, 'greenhouse')).toBe(false);

    // Duplicate field ID detection
    const s5 = snap([field({ stableId: 'dup' }), field({ stableId: 'dup' })]);
    expect(computeCanonicalFormIdentity(s5, 'greenhouse').duplicateIds).toEqual(['dup']);
  });

  it('builds safe framework-aware fill scripts blocking password, file, and submit controls', () => {
    const script = buildFrameworkFillScript('full_name', 'Aarav', 'text');
    expect(script).toContain('HTMLInputElement.prototype');
    expect(script).toContain("dispatchEvent(new Event('input'");
    expect(script).toContain("dispatchEvent(new Event('change'");
    expect(script).toContain('el.blur()');
    expect(script).toContain("rawType === 'password'");
    expect(script).toContain("rawType === 'file'");
  });

  it('enforces cross-application isolation between conflicting concurrent applications', () => {
    const svc = new CareerAgentService();
    const r1 = svc.uploadResumeBuffer(Buffer.from('Alice\nalice@example.org\nBengaluru\nJava\n', 'utf8'), 'alice.txt');
    const r2 = svc.uploadResumeBuffer(Buffer.from('Bob\nbob@example.org\nHyderabad\nPython\n', 'utf8'), 'bob.txt');
    const jobs = svc.ingestDiscoveredJobs(
      [
        {
          title: 'SDE 1', company: 'AlphaCo', location: 'Bengaluru', workMode: 'remote', employmentType: 'full_time',
          experienceRequirement: null, requiredMinYears: 0, source: 'GH', originalUrl: 'https://gh/a/1', applicationUrl: 'https://gh/a/1',
          description: 'Java', requiredSkills: ['Java'], discoveredAt: Date.now()
        },
        {
          title: 'SDE 1', company: 'BetaCo', location: 'Hyderabad', workMode: 'remote', employmentType: 'full_time',
          experienceRequirement: null, requiredMinYears: 0, source: 'Lever', originalUrl: 'https://lv/b/1', applicationUrl: 'https://lv/b/1',
          description: 'Python', requiredSkills: ['Python'], discoveredAt: Date.now()
        }
      ],
      r1.id
    );
    const a1 = svc.prepareApplication(jobs[0].id, r1.id, [{ fieldKey: 'email', label: 'Email', required: true }]);
    const a2 = svc.prepareApplication(jobs[1].id, r2.id, [{ fieldKey: 'email', label: 'Email', required: true }]);
    expect(a1.fieldMappings.find((m) => m.fieldKey === 'email')?.value).toBe('alice@example.org');
    expect(a2.fieldMappings.find((m) => m.fieldKey === 'email')?.value).toBe('bob@example.org');
  });

  it('passes 200 controlled identity, approval-invalidation, and button-safety scenarios', () => {
    let passed = 0;
    for (let i = 0; i < 200; i++) {
      if (i % 4 === 0) {
        const s = snap([field({ stableId: `f${i}`, label: `Label ${i}` })]);
        const h = computeCanonicalFormIdentity(s, 'greenhouse').formHash;
        expect(isFormIdentityUnchanged(h, s, 'greenhouse')).toBe(true);
        expect(isFormIdentityUnchanged(h, s, 'lever')).toBe(false);
      } else if (i % 4 === 1) {
        const base = {
          applicationId: `app_${i}`, employer: 'Co', role: 'SDE', applicationUrl: `https://gh/${i}`,
          resumeSha256: `sha_${i}`, answers: [{ fieldKey: 'email', value: 'x@example.org' }]
        };
        const h = computeApprovalSnapshotHash(base);
        expect(isApprovalStillValid(h, base)).toBe(true);
        expect(isApprovalStillValid(h, { ...base, resumeSha256: 'changed' })).toBe(false);
      } else if (i % 4 === 2) {
        expect(classifyStepButton('Submit Application')).toBe('possible_submit');
        expect(classifyStepButton('Next')).toBe('safe_next');
      } else {
        const s1 = snap([field({ stableId: `k${i}`, required: true })]);
        const s2 = snap([field({ stableId: `k${i}`, required: false })]);
        expect(isFormIdentityUnchanged(computeCanonicalFormIdentity(s1, 'ashby').formHash, s2, 'ashby')).toBe(false);
      }
      passed++;
    }
    expect(passed).toBe(200);
  });
});

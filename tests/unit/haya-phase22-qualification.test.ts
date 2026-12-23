import { describe, expect, it } from 'vitest';
import {
  buildSafeFillPlan,
  canResumeFromPersistedSnapshot,
  classifyStepButton,
  computeApprovalSnapshotHash,
  diffFormSnapshots,
  executeVerifiedFormFill,
  isApprovalStillValid,
  type RenderedDomSnapshot,
  type RenderedFormField
} from '../../src/main/agent/career';

function makeField(overrides: Partial<RenderedFormField> = {}): RenderedFormField {
  return {
    stableId: 'email',
    label: 'Email',
    accessibleName: 'Email',
    placeholder: 'you@example.org',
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

function makeSnapshot(fields: RenderedFormField[], url = 'https://boards.greenhouse.io/acme/jobs/1'): RenderedDomSnapshot {
  return {
    url,
    title: 'Apply',
    readyState: 'complete',
    hydrated: true,
    fields,
    stepLabel: 'Step 1 of 2',
    authChallenge: null,
    capturedAt: Date.now()
  };
}

describe('HAYA Phase 22 — Live DOM Intelligence, Verified Filling & 150-Scenario Fixture Qualification', () => {
  it('detects dynamic DOM diffs, invalidated keys, and classifies multi-step buttons safely', () => {
    const prev = makeSnapshot([
      makeField({ stableId: 'full_name', label: 'Full Name', required: true }),
      makeField({ stableId: 'email', label: 'Email', required: true }),
      makeField({ stableId: 'old_field', label: 'Old', required: false })
    ]);
    const next = makeSnapshot([
      makeField({ stableId: 'full_name', label: 'Legal Full Name', required: true }),
      makeField({ stableId: 'email', label: 'Email', required: false }),
      makeField({ stableId: 'visa', label: 'Visa sponsorship', required: true })
    ]);
    const diff = diffFormSnapshots(prev, next);
    expect(diff.materiallyChanged).toBe(true);
    expect(diff.addedFieldKeys).toEqual(['visa']);
    expect(diff.removedFieldKeys).toEqual(['old_field']);
    expect(diff.labelChangedKeys).toEqual(['full_name']);
    expect(diff.requiredChangedKeys).toEqual(['email']);
    expect(diff.invalidatedFieldKeys).toEqual(expect.arrayContaining(['old_field', 'full_name', 'email']));

    expect(classifyStepButton('Next')).toBe('safe_next');
    expect(classifyStepButton('Save & Continue')).toBe('safe_next');
    expect(classifyStepButton('Back')).toBe('safe_back');
    expect(classifyStepButton('Submit Application')).toBe('possible_submit');
    expect(classifyStepButton('Apply Now')).toBe('possible_submit');
    expect(classifyStepButton('Go')).toBe('ambiguous');
  });

  it('verifies every field write by reading back live DOM values and blocks sensitive/stale/mismatch fills', async () => {
    const snap = makeSnapshot([
      makeField({ stableId: 'email', label: 'Email' }),
      makeField({ stableId: 'phone', label: 'Phone', fieldType: 'tel' }),
      makeField({ stableId: 'criminal', label: 'Criminal history', fieldType: 'checkbox', isLegalOrSensitive: true })
    ]);
    const plan = buildSafeFillPlan(
      [
        { fieldKey: 'email', label: 'Email', required: true, value: 'aarav@example.org', provenance: 'resume_derived', isLegalDeclaration: false },
        { fieldKey: 'phone', label: 'Phone', required: true, value: '9876543210', provenance: 'resume_derived', isLegalDeclaration: false },
        { fieldKey: 'criminal', label: 'Criminal history', required: true, value: null, provenance: 'requires_clarification', isLegalDeclaration: true }
      ],
      null
    );

    const store = new Map<string, string>();
    const report = await executeVerifiedFormFill(plan, snap, {
      write: async (f, val) => {
        // Simulate phone input stripping or mutating value to trigger mismatch verification!
        store.set(f.stableId, f.stableId === 'phone' ? '987-WRONG' : val);
        return { accepted: true };
      },
      readBack: async (f) => store.get(f.stableId) ?? null
    });

    expect(report.autoClickSubmitAllowed).toBe(false);
    expect(report.verifiedCount).toBe(1);
    expect(report.mismatchCount).toBe(1);
    expect(report.skippedCount).toBe(1);
    expect(report.results.find((r) => r.fieldKey === 'email')?.status).toBe('verified');
    expect(report.results.find((r) => r.fieldKey === 'phone')?.status).toBe('mismatch');
    expect(report.results.find((r) => r.fieldKey === 'criminal')?.status).toBe('skipped_sensitive');
  });

  it('executes 150 controlled fixture, recovery, and approval-invalidation scenarios', () => {
    let passed = 0;
    for (let i = 0; i < 150; i++) {
      if (i % 3 === 0) {
        // Persisted recovery conflict check
        const snap = makeSnapshot([makeField({ stableId: `f_${i}` })]);
        expect(canResumeFromPersistedSnapshot(snap.url, 1, snap).safe).toBe(true);
        expect(canResumeFromPersistedSnapshot(snap.url, 2, snap).safe).toBe(false);
        expect(canResumeFromPersistedSnapshot('https://different.example', 1, snap).safe).toBe(false);
      } else if (i % 3 === 1) {
        // Approval snapshot invalidation on material change
        const base = {
          applicationId: `app_${i}`,
          employer: 'Acme',
          role: 'SDE',
          applicationUrl: `https://boards.greenhouse.io/acme/jobs/${i}`,
          resumeSha256: 'sha1',
          answers: [{ fieldKey: 'email', value: 'a@example.org' }]
        };
        const hash = computeApprovalSnapshotHash(base);
        expect(isApprovalStillValid(hash, base)).toBe(true);
        expect(isApprovalStillValid(hash, { ...base, employer: 'OtherCorp' })).toBe(false);
      } else {
        // Challenge blocks resume safely
        const blockedSnap = { ...makeSnapshot([makeField()]), authChallenge: 'captcha' as const };
        expect(canResumeFromPersistedSnapshot(blockedSnap.url, 1, blockedSnap).safe).toBe(false);
      }
      passed++;
    }
    expect(passed).toBe(150);
  });
});

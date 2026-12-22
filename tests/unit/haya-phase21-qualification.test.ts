import { describe, expect, it } from 'vitest';
import {
  buildApplicationReadinessReport,
  buildSafeFillPlan,
  canTransitionReadinessState,
  computeApprovalSnapshotHash,
  inspectApplicationPageHtml,
  isApprovalStillValid,
  redactSensitiveCareerLog
} from '../../src/main/agent/career';

describe('HAYA Phase 21 — Readiness Engine, Approval Snapshot, Fixtures & Security', () => {
  it('enforces deterministic readiness state transitions and blocks illegal jumps', () => {
    expect(canTransitionReadinessState('DISCOVERED', 'INSPECTING')).toBe(true);
    expect(canTransitionReadinessState('INSPECTING', 'INSPECTED')).toBe(true);
    expect(canTransitionReadinessState('INSPECTED', 'NEEDS_USER_ANSWERS')).toBe(true);
    expect(canTransitionReadinessState('NEEDS_USER_ANSWERS', 'READY_FOR_REVIEW')).toBe(true);
    expect(canTransitionReadinessState('READY_FOR_REVIEW', 'AWAITING_APPROVAL')).toBe(true);
    expect(canTransitionReadinessState('AWAITING_APPROVAL', 'APPROVED')).toBe(true);
    // Illegal jumps must be blocked!
    expect(canTransitionReadinessState('NEEDS_USER_ANSWERS', 'APPROVED')).toBe(false);
    expect(canTransitionReadinessState('SUBMITTED_VERIFIED', 'SUBMITTING')).toBe(false);
    expect(canTransitionReadinessState('CANCELLED', 'APPROVED')).toBe(false);
  });

  it('invalidates approval immediately when any answer, resume, or destination URL changes', () => {
    const base = {
      applicationId: 'app_1',
      employer: 'Acme Corp',
      role: 'SDE 1',
      applicationUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      resumeSha256: 'abc123',
      answers: [
        { fieldKey: 'email', value: 'user@example.org' },
        { fieldKey: 'notice_period', value: '30 days' }
      ]
    };
    const approvedHash = computeApprovalSnapshotHash(base);
    expect(isApprovalStillValid(approvedHash, base)).toBe(true);
    // Changed answer -> INVALID
    expect(
      isApprovalStillValid(approvedHash, {
        ...base,
        answers: [
          { fieldKey: 'email', value: 'user@example.org' },
          { fieldKey: 'notice_period', value: '60 days' }
        ]
      })
    ).toBe(false);
    // Changed resume -> INVALID
    expect(isApprovalStillValid(approvedHash, { ...base, resumeSha256: 'xyz999' })).toBe(false);
    // Changed destination URL -> INVALID
    expect(isApprovalStillValid(approvedHash, { ...base, applicationUrl: 'https://evil.example/phish' })).toBe(false);
  });

  it('inspects controlled ATS fixtures (Greenhouse, Lever, Ashby, Workday, CAPTCHA, conditional, legal)', () => {
    const ghHtml = `
      <form id="grnhse_app">
        <label for="first_name">First Name *</label><input id="first_name" name="first_name" required />
        <label for="resume">Resume/CV *</label><input id="resume" type="file" name="resume" required />
        <div role="combobox" aria-haspopup="listbox">Location</div>
        <div data-conditional="true">If yes, please explain visa sponsorship.</div>
        <label for="decl">Criminal history declaration</label><input id="decl" type="checkbox" required />
        <p>I agree to the privacy policy.</p>
        <button type="submit">Submit Application</button>
      </form>
    `;
    const insp = inspectApplicationPageHtml('https://boards.greenhouse.io/acme/jobs/42', ghHtml);
    expect(insp.atsPlatform).toBe('greenhouse');
    expect(insp.requiredCount).toBe(3);
    expect(insp.fileUploadFields).toHaveLength(1);
    expect(insp.customDropdownCount).toBe(1);
    expect(insp.conditionalSectionsDetected).toBe(true);
    expect(insp.legalDeclarations).toHaveLength(1);
    expect(insp.consentRequired).toBe(true);
    expect(insp.submitControlDetected).toBe(true);

    const captchaHtml = `<form><p>Please verify you are human (reCAPTCHA)</p><input name="email" /></form>`;
    const capInsp = inspectApplicationPageHtml('https://jobs.lever.co/acme/1', captchaHtml);
    expect(capInsp.atsPlatform).toBe('lever');
    expect(capInsp.authChallenge).toBe('captcha');
  });

  it('builds safe fill plans (never auto-fills legal declarations or submits) and redacts logs', () => {
    const mappings = [
      { fieldKey: 'email', label: 'Email', required: true, value: 'a@example.org', provenance: 'resume_derived' as const, isLegalDeclaration: false },
      { fieldKey: 'notice_period', label: 'Notice Period', required: true, value: null, provenance: 'requires_clarification' as const, isLegalDeclaration: false },
      { fieldKey: 'criminal', label: 'Criminal history', required: true, value: null, provenance: 'requires_clarification' as const, isLegalDeclaration: true }
    ];
    const report = buildApplicationReadinessReport({
      mappings,
      resumeUploadRequired: true,
      resumeProvided: true,
      authChallenge: null
    });
    expect(report.state).toBe('NEEDS_USER_ANSWERS');
    expect(report.completeFields).toEqual(['Email']);
    expect(report.missingFields).toEqual(['Notice Period']);
    expect(report.legalDeclarations).toEqual(['Criminal history']);

    const plan = buildSafeFillPlan(mappings, null);
    expect(plan.autoClickSubmitAllowed).toBe(false);
    expect(plan.autofill).toHaveLength(1);
    expect(plan.leaveUntouched).toHaveLength(2);

    const blockedPlan = buildSafeFillPlan(mappings, 'captcha');
    expect(blockedPlan.autofill).toHaveLength(0);
    expect(blockedPlan.blockedByChallenge).toBe('captcha');

    const safeLog = redactSensitiveCareerLog({
      applicationId: 'app_1',
      employer: 'Acme',
      state: 'NEEDS_USER_ANSWERS',
      fieldCount: 3,
      email: 'secret@example.org',
      phone: '+91-9999999999',
      answers: { notice_period: '30 days' }
    });
    expect(JSON.stringify(safeLog)).not.toContain('secret@example.org');
    expect(JSON.stringify(safeLog)).not.toContain('9999999999');
    expect(JSON.stringify(safeLog)).not.toContain('30 days');
  });
});

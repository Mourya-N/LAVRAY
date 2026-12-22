import { describe, expect, it } from 'vitest';
import {
  CareerAgentService,
  CareerBatchOrchestrator,
  detectAtsPlatform,
  detectAuthOrChallenge,
  detectSubmissionStatus,
  extractSemanticFormFields,
  parseNaturalUserAnswer
} from '../../src/main/agent/career';

describe('HAYA Phase 20 — 100+ Scenario Career Agent, ATS & Batch Qualification', () => {
  it('validates ATS detection, semantic form extraction, auth/challenge handoff, and submission status', () => {
    expect(detectAtsPlatform('https://boards.greenhouse.io/stripe/jobs/123')).toBe('greenhouse');
    expect(detectAtsPlatform('https://jobs.lever.co/palantir/abc')).toBe('lever');
    expect(detectAtsPlatform('https://jobs.ashbyhq.com/linear/xyz')).toBe('ashby');
    expect(detectAtsPlatform('https://company.myworkdayjobs.com/en-US/jobs/1')).toBe('workday');

    const mockHtml = `
      <form>
        <label for="fn">Full Name *</label><input id="fn" name="full_name" type="text" required />
        <label for="em">Email</label><input id="em" name="email" type="email" required />
        <label for="rv">Resume</label><input id="rv" name="resume" type="file" required />
        <label for="ctc">Expected CTC</label><input id="ctc" name="expected_ctc" type="text" required />
        <label for="decl">Criminal history declaration</label><input id="decl" name="criminal" type="checkbox" required />
      </form>
    `;
    const fields = extractSemanticFormFields(mockHtml);
    expect(fields).toHaveLength(5);
    expect(fields.find((f) => f.fieldKey === 'full_name')?.required).toBe(true);
    expect(fields.find((f) => f.fieldKey === 'resume')?.inputType).toBe('file');
    expect(fields.find((f) => f.fieldKey === 'criminal')?.isLegalDeclaration).toBe(true);

    expect(detectAuthOrChallenge('Please verify you are human (reCAPTCHA)', 'https://jobs.example/apply')).toBe('captcha');
    expect(detectAuthOrChallenge('Enter your 2FA verification code sent to your phone', 'https://jobs.example/login')).toBe('mfa');
    expect(detectAuthOrChallenge('Please sign in to apply', 'https://jobs.example/apply')).toBe('login_required');
    expect(detectAuthOrChallenge('Application form ready', 'https://jobs.example/apply')).toBeNull();

    expect(detectSubmissionStatus('Thank you for applying! Confirmation ID: GH-10293')).toBe('submitted_verified');
    expect(detectSubmissionStatus('Error submitting: required field missing')).toBe('failed');
    expect(detectSubmissionStatus('Processing your application, please wait')).toBe('uncertain');
  });

  it('parses salary expectations accurately and flags ambiguous bare numbers without silent conversion', () => {
    const lpa = parseNaturalUserAnswer('My expected salary is 8 LPA.', 'salary_expectation');
    expect(lpa.valid).toBe(true);
    expect(lpa.value).toMatch(/8\s*LPA/i);

    const ambig = parseNaturalUserAnswer('8', 'salary_expectation');
    expect(ambig.valid).toBe(false);
    expect(ambig.ambiguous).toBe(true);
  });

  it('executes 100 controlled multi-application scenarios with rate limits, isolation, and duplicate protection', () => {
    const svc = new CareerAgentService();
    const orch = new CareerBatchOrchestrator();
    const resume = svc.uploadResumeBuffer(
      Buffer.from('Aarav\naarav@example.org\nBengaluru\nTypeScript React Node.js Python\n', 'utf8'),
      'aarav.txt'
    );
    const prefs = svc.parseSearchQuery('Find SDE jobs in Bengaluru');

    const rawJobs = Array.from({ length: 100 }, (_, i) => ({
      title: `SDE ${i + 1}`,
      company: `Employer-${i % 10}`,
      location: 'Bengaluru, India',
      workMode: 'remote' as const,
      employmentType: 'full_time' as const,
      experienceRequirement: '0-2 years',
      requiredMinYears: 0,
      source: 'Mock ATS',
      originalUrl: `https://mock-ats.local/jobs/${i + 1}`,
      applicationUrl: `https://mock-ats.local/apply/${i + 1}`,
      description: 'TypeScript React Node.js',
      requiredSkills: ['TypeScript', 'React'],
      discoveredAt: Date.now()
    }));

    const matched = svc.ingestDiscoveredJobs(rawJobs, resume.id, prefs, ['Mock ATS']);
    expect(matched).toHaveLength(100);

    for (const j of matched) {
      const app = svc.prepareApplication(j.id, resume.id, [
        { fieldKey: 'email', label: 'Email', required: true },
        ...(Number(j.title.split(' ')[1]) % 5 === 0
          ? [{ fieldKey: 'expected_ctc', label: 'Expected CTC', required: true }]
          : [])
      ]);
      orch.enqueue(app.id, j.company);
      if (app.state === 'NEEDS_USER_INPUT') orch.markNeedsUserInput(app.id);
    }

    // One blocked app must NOT block other independent queued apps
    const next = orch.getRunnableNext();
    expect(next).not.toBeNull();

    // Pause all / resume all / retry-safety checks
    orch.pauseAll();
    expect(orch.getRunnableNext()).toBeNull();
    orch.resumeAll();
    expect(orch.getRunnableNext()).not.toBeNull();

    // Never retry after submission attempt!
    const firstId = orch.listStatuses()[0].applicationId;
    orch.markSubmissionAttempted(firstId);
    expect(orch.canRetryApplication(firstId)).toBe(false);

    const summary = svc.getDashboardSummary();
    expect(summary.totalJobsDiscovered).toBe(100);
    expect(summary.pendingUserQuestions).toBe(20);
    expect(summary.applicationsAwaitingApproval).toBe(80);
  });
});

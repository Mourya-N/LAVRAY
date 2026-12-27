import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CareerAgentService } from '../../src/main/agent/career/career-agent-service';
import { extractTextFromResumeBuffer } from '../../src/main/agent/career/resume-parser';

const SAMPLE_RESUME_TXT = `Aarav Sharma
aarav.sharma@example.org
+91-9876543210
Bengaluru, India
https://github.com/aarav-dev
https://linkedin.com/in/aarav-sharma
B.Tech in Computer Science
National Institute of Technology Karnataka
2026
CGPA: 8.9/10

Skills
TypeScript, Java, Python, React, Node.js, Spring Boot, PostgreSQL, Docker, Git

Projects
Distributed Task Queue in Go and Redis
`;

describe('HAYA Phase 19 — Autonomous Career Agent E2E Workflow (25 Scenarios)', () => {
  it('supports TXT, PDF, and DOCX resume extraction without inventing missing facts', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-career-'));
    const storePath = path.join(tmpDir, 'career.json');
    const svc = new CareerAgentService(storePath);

    const txtRes = svc.uploadResumeBuffer(Buffer.from(SAMPLE_RESUME_TXT, 'utf8'), 'aarav.txt');
    expect(txtRes.fullName.value).toBe('Aarav Sharma');
    expect(txtRes.email.value).toBe('aarav.sharma@example.org');
    expect(txtRes.githubUrl.value).toBe('https://github.com/aarav-dev');
    expect(txtRes.programmingLanguages).toContain('TypeScript');
    expect(txtRes.frameworks).toContain('React');
    expect(txtRes.certifications).toEqual([]); // Never fabricated!

    const pdfLike = Buffer.from('%PDF-1.4\nBT (Priya Nair) Tj (priya@example.org) Tj (Python React Docker) Tj ET', 'latin1');
    const pdfExt = extractTextFromResumeBuffer(pdfLike, 'priya.pdf');
    expect(pdfExt.mimeType).toBe('application/pdf');
    expect(pdfExt.text).toContain('Priya Nair');

    const docxLike = Buffer.from('<w:document><w:p><w:r><w:t>Rohan Verma rohan@example.org Java Spring Boot</w:t></w:r></w:p></w:document>', 'utf8');
    const docxExt = extractTextFromResumeBuffer(docxLike, 'rohan.docx');
    expect(docxExt.text).toContain('Rohan Verma');

    const corrected = svc.correctResumeField(txtRes.id, 'location', 'Hyderabad, India');
    expect(corrected.location.value).toBe('Hyderabad, India');
    expect(corrected.location.provenance).toBe('user_corrected');
    expect(svc.deleteResume(pdfExt.text ? 'nonexistent' : '')).toBe(false);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('runs complete resumable search -> match -> form -> missing-info Q&A -> explicit approval -> verified submit', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-career-flow-'));
    const storePath = path.join(tmpDir, 'career.json');
    const svc = new CareerAgentService(storePath);

    const resume = svc.uploadResumeBuffer(Buffer.from(SAMPLE_RESUME_TXT, 'utf8'), 'aarav.txt');
    const prefs = svc.parseSearchQuery('Find entry-level SDE jobs in Bengaluru using TypeScript and React remote exclude BadCorp');
    expect(prefs.titles).toContain('SDE');
    expect(prefs.locations).toContain('Bengaluru');
    expect(prefs.workMode).toBe('remote');
    expect(prefs.excludedCompanies).toContain('BadCorp');

    const jobs = svc.ingestDiscoveredJobs(
      [
        {
          title: 'SDE 1',
          company: 'Acme Cloud',
          location: 'Bengaluru, India',
          workMode: 'remote',
          employmentType: 'full_time',
          experienceRequirement: '0-2 years',
          requiredMinYears: 0,
          source: 'Direct Career Page',
          originalUrl: 'https://careers.acme.example/jobs/sde-1',
          applicationUrl: 'https://careers.acme.example/apply/sde-1',
          description: 'Build TypeScript, React, and PostgreSQL systems.',
          requiredSkills: ['TypeScript', 'React', 'PostgreSQL', 'Docker'],
          discoveredAt: Date.now()
        },
        // Duplicate listing should be deduplicated
        {
          title: 'SDE 1',
          company: 'Acme Cloud',
          location: 'Bengaluru, India',
          workMode: 'remote',
          employmentType: 'full_time',
          experienceRequirement: '0-2 years',
          requiredMinYears: 0,
          source: 'Job Board',
          originalUrl: 'https://careers.acme.example/jobs/sde-1',
          applicationUrl: 'https://careers.acme.example/apply/sde-1',
          description: 'Duplicate listing',
          requiredSkills: ['TypeScript'],
          discoveredAt: Date.now()
        },
        {
          title: 'SDE 1',
          company: 'BadCorp',
          location: 'Bengaluru, India',
          workMode: 'remote',
          employmentType: 'full_time',
          experienceRequirement: '0-2 years',
          requiredMinYears: 0,
          source: 'Job Board',
          originalUrl: 'https://badcorp.example/jobs/1',
          applicationUrl: 'https://badcorp.example/apply/1',
          description: 'Excluded company',
          requiredSkills: ['TypeScript'],
          discoveredAt: Date.now()
        }
      ],
      resume.id,
      prefs,
      ['Direct Career Page', 'Job Board']
    );

    expect(jobs).toHaveLength(2); // Deduplicated!
    const acme = jobs.find((j) => j.company === 'Acme Cloud')!;
    const bad = jobs.find((j) => j.company === 'BadCorp')!;
    expect(acme.matchTier).toBe('strong');
    expect(bad.matchTier).toBe('ineligible');

    const app = svc.prepareApplication(acme.id, resume.id, [
      { fieldKey: 'full_name', label: 'Full Name', required: true },
      { fieldKey: 'email', label: 'Email', required: true },
      { fieldKey: 'notice_period', label: 'Notice Period', required: true },
      { fieldKey: 'criminal_decl', label: 'Criminal history declaration', required: true, isLegalDeclaration: true }
    ]);

    expect(app.state).toBe('NEEDS_USER_INPUT');
    expect(app.pendingQuestionIds).toHaveLength(2);
    // Cannot submit before approval or while questions open
    expect(() => svc.approveApplicationForSubmission(app.id, true)).toThrow(/unanswered/i);
    expect(() => svc.verifyAndRecordSubmission(app.id, 'Thank you for applying!', acme.applicationUrl)).toThrow(/approval/i);

    // Reload from disk to verify workflow persistence & resumption
    const reloaded = new CareerAgentService(storePath);
    const pending = reloaded.listPendingQuestions();
    expect(pending).toHaveLength(2);

    const noticeQ = pending.find((q) => q.category === 'notice_period')!;
    const legalQ = pending.find((q) => q.category === 'legal_declaration')!;
    reloaded.answerPendingQuestion(noticeQ.id, 'My notice period is 30 days.', true);
    const done = reloaded.answerPendingQuestion(legalQ.id, 'Confirmed by user: No', true); // must NOT save legal decl as reusable!
    expect(done.application.state).toBe('READY_FOR_REVIEW');
    expect(reloaded.listResumes()[0].confirmedDefaults.notice_period).toBe('30 days');
    expect(reloaded.listResumes()[0].confirmedDefaults.criminal_decl).toBeUndefined();

    // Explicit approval + verified submission + duplicate prevention
    reloaded.approveApplicationForSubmission(app.id, true);
    const submitted = reloaded.verifyAndRecordSubmission(
      app.id,
      'Thank you for applying! Confirmation ID: ACME-99421',
      'https://careers.acme.example/apply/sde-1/confirmed'
    );
    expect(submitted.state).toBe('SUBMITTED');
    expect(submitted.submissionEvidence?.verified).toBe(true);
    expect(submitted.submissionEvidence?.confirmationId).toBe('ACME-99421');

    // Duplicate submission blocked
    expect(() => reloaded.approveApplicationForSubmission(app.id, true)).toThrow(/duplicate/i);
    expect(() => reloaded.verifyAndRecordSubmission(app.id, 'Thank you', acme.applicationUrl)).toThrow(/duplicate/i);

    const summary = reloaded.getDashboardSummary();
    expect(summary.totalJobsDiscovered).toBe(2);
    expect(summary.strongMatches).toBe(1);
    expect(summary.confirmedSubmissions).toBe(1);
    expect(summary.pendingUserQuestions).toBe(0);

    // CAPTCHA / MFA handoff
    const badApp = reloaded.prepareApplication(bad.id, resume.id, [{ fieldKey: 'email', label: 'Email', required: true }]);
    const handedOff = reloaded.markHandoffRequired(badApp.id, 'captcha');
    expect(handedOff.handoffReason).toBe('captcha');
    expect(handedOff.state).toBe('NEEDS_USER_INPUT');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

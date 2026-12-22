import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CareerDashboardSummary,
  JobApplicationRecord,
  JobListing,
  JobSearchPreferences,
  PendingQuestion,
  ResumeProfile,
  SubmissionEvidence
} from './types';
import { applyResumeCorrection, extractTextFromResumeBuffer, parseResumeText } from './resume-parser';
import { deduplicateJobs, matchJobToResume, parseJobSearchRequest } from './job-matcher';
import {
  createPendingQuestion,
  mapFormFieldsFromResume,
  parseNaturalUserAnswer,
  type FormFieldDescriptor
} from './question-engine';

interface CareerStoreData {
  resumes: ResumeProfile[];
  jobs: JobListing[];
  applications: JobApplicationRecord[];
  questions: PendingQuestion[];
  searchHistory: Array<{ query: string; timestamp: number; sourcesSearched: string[]; count: number }>;
}

export class CareerAgentService {
  private data: CareerStoreData = {
    resumes: [],
    jobs: [],
    applications: [],
    questions: [],
    searchHistory: []
  };

  constructor(private readonly persistPath?: string) {
    this.load();
  }

  private load(): void {
    if (!this.persistPath || !fs.existsSync(this.persistPath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.persistPath, 'utf8')) as Partial<CareerStoreData>;
      this.data = {
        resumes: parsed.resumes ?? [],
        jobs: parsed.jobs ?? [],
        applications: parsed.applications ?? [],
        questions: parsed.questions ?? [],
        searchHistory: parsed.searchHistory ?? []
      };
    } catch {
      // Preserve clean empty store if corrupted
    }
  }

  private save(): void {
    if (!this.persistPath) return;
    fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
    fs.writeFileSync(this.persistPath, JSON.stringify(this.data, null, 2), 'utf8');
  }

  public uploadResumeBuffer(buffer: Buffer, filename: string): ResumeProfile {
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const { text, mimeType } = extractTextFromResumeBuffer(buffer, filename);
    const profile = parseResumeText(text, filename, mimeType, sha256);
    this.data.resumes = [profile, ...this.data.resumes.filter((r) => r.sha256 !== sha256)];
    this.save();
    return profile;
  }

  public listResumes(): ResumeProfile[] {
    return this.data.resumes;
  }

  public deleteResume(resumeId: string): boolean {
    const before = this.data.resumes.length;
    this.data.resumes = this.data.resumes.filter((r) => r.id !== resumeId);
    this.save();
    return this.data.resumes.length < before;
  }

  public correctResumeField(
    resumeId: string,
    fieldKey: Parameters<typeof applyResumeCorrection>[1],
    value: string
  ): ResumeProfile {
    const idx = this.data.resumes.findIndex((r) => r.id === resumeId);
    if (idx === -1) throw new Error('Resume not found');
    const updated = applyResumeCorrection(this.data.resumes[idx], fieldKey, value);
    this.data.resumes[idx] = updated;
    this.save();
    return updated;
  }

  public parseSearchQuery(rawQuery: string): JobSearchPreferences {
    return parseJobSearchRequest(rawQuery);
  }

  public ingestDiscoveredJobs(
    rawJobs: Array<
      Omit<
        JobListing,
        'id' | 'matchScore' | 'matchTier' | 'matchingSkills' | 'missingQualifications' | 'eligibilityStatus' | 'dedupeKey'
      >
    >,
    resumeId: string,
    prefs?: JobSearchPreferences,
    sourcesSearched: string[] = []
  ): JobListing[] {
    const resume = this.data.resumes.find((r) => r.id === resumeId);
    if (!resume) throw new Error('Resume not found');
    const matched = rawJobs.map((j) => matchJobToResume(j, resume, prefs));
    const deduped = deduplicateJobs([...this.data.jobs, ...matched]);
    this.data.jobs = deduped;
    if (prefs) {
      this.data.searchHistory.unshift({
        query: prefs.rawQuery,
        timestamp: Date.now(),
        sourcesSearched,
        count: matched.length
      });
    }
    this.save();
    return deduped;
  }

  public listJobs(): JobListing[] {
    return this.data.jobs;
  }

  public prepareApplication(jobId: string, resumeId: string, formFields: FormFieldDescriptor[]): JobApplicationRecord {
    const job = this.data.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Job listing not found');
    const resume = this.data.resumes.find((r) => r.id === resumeId);
    if (!resume) throw new Error('Resume not found');

    // Duplicate-submission prevention
    const existing = this.data.applications.find((a) => a.dedupeKey === job.dedupeKey && a.state !== 'REJECTED_BY_USER');
    if (existing) return existing;

    const appId = `app_${crypto.randomUUID().slice(0, 8)}`;
    const { mappings, missingFields } = mapFormFieldsFromResume(formFields, resume);
    const pendingQuestions: PendingQuestion[] = [];

    for (const mf of missingFields) {
      const q = createPendingQuestion(appId, job.company, job.title, mf);
      pendingQuestions.push(q);
      this.data.questions.push(q);
    }

    const now = Date.now();
    const record: JobApplicationRecord = {
      id: appId,
      job,
      resumeId,
      state: pendingQuestions.length > 0 ? 'NEEDS_USER_INPUT' : 'READY_FOR_REVIEW',
      fieldMappings: mappings,
      pendingQuestionIds: pendingQuestions.map((q) => q.id),
      userApprovedForSubmission: false,
      approvalTimestamp: null,
      submissionAttempted: false,
      submissionEvidence: null,
      handoffReason: null,
      error: null,
      dedupeKey: job.dedupeKey,
      createdAt: now,
      updatedAt: now
    };
    this.data.applications.push(record);
    this.save();
    return record;
  }

  public answerPendingQuestion(
    questionId: string,
    rawAnswer: string,
    saveAsReusable = false
  ): { question: PendingQuestion; application: JobApplicationRecord } {
    const q = this.data.questions.find((x) => x.id === questionId);
    if (!q) throw new Error('Pending question not found');
    const parsed = parseNaturalUserAnswer(rawAnswer, q.category);
    if (!parsed.valid) throw new Error('Answer cannot be empty');

    q.answeredValue = parsed.value;
    q.savedAsReusable = saveAsReusable;
    q.answeredAt = Date.now();

    const app = this.data.applications.find((a) => a.id === q.applicationId);
    if (!app) throw new Error('Linked application not found');

    const mapping = app.fieldMappings.find((m) => m.fieldKey === q.fieldKey);
    if (mapping) {
      mapping.value = parsed.value;
      mapping.provenance = 'user_provided';
    }

    // Only persist reusable profile defaults when user explicitly confirms (never legal declarations!)
    if (saveAsReusable && q.category !== 'legal_declaration') {
      const resume = this.data.resumes.find((r) => r.id === app.resumeId);
      if (resume) {
        resume.confirmedDefaults[q.fieldKey] = parsed.value;
        resume.updatedAt = Date.now();
      }
    }

    const stillOpen = this.data.questions.some(
      (x) => app.pendingQuestionIds.includes(x.id) && x.answeredValue === null
    );
    app.state = stillOpen ? 'NEEDS_USER_INPUT' : 'READY_FOR_REVIEW';
    app.updatedAt = Date.now();
    this.save();
    return { question: q, application: app };
  }

  public approveApplicationForSubmission(applicationId: string, explicitApproval: boolean): JobApplicationRecord {
    const app = this.data.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Application not found');
    if (!explicitApproval) {
      app.state = 'REJECTED_BY_USER';
      app.updatedAt = Date.now();
      this.save();
      return app;
    }
    if (app.state === 'NEEDS_USER_INPUT') {
      throw new Error('Cannot approve application while required questions remain unanswered.');
    }
    if (app.state === 'SUBMITTED' || app.submissionAttempted) {
      throw new Error('Duplicate submission blocked: application was already submitted or attempted.');
    }
    app.userApprovedForSubmission = true;
    app.approvalTimestamp = Date.now();
    app.updatedAt = Date.now();
    this.save();
    return app;
  }

  public markHandoffRequired(applicationId: string, reason: 'captcha' | 'mfa' | 'login_required'): JobApplicationRecord {
    const app = this.data.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Application not found');
    app.handoffReason = reason;
    app.state = 'NEEDS_USER_INPUT';
    app.updatedAt = Date.now();
    this.save();
    return app;
  }

  public verifyAndRecordSubmission(
    applicationId: string,
    pageText: string,
    resultingUrl: string
  ): JobApplicationRecord {
    const app = this.data.applications.find((a) => a.id === applicationId);
    if (!app) throw new Error('Application not found');
    if (!app.userApprovedForSubmission) {
      throw new Error('Authorization violation: final submission requires explicit user approval.');
    }
    if (app.state === 'SUBMITTED') {
      throw new Error('Duplicate submission blocked.');
    }

    app.submissionAttempted = true;
    const confirmMatch = pageText.match(
      /(?:thank you for applying|application (?:submitted|received|confirmed)|confirmation\s*(?:id|number|#)\s*[:=-]?\s*[A-Z0-9-]+)/i
    );
    const idMatch = pageText.match(/(?:confirmation\s*(?:id|number|#)\s*[:=-]?\s*)([A-Z0-9-]{4,})/i);

    const evidence: SubmissionEvidence = {
      verified: Boolean(confirmMatch),
      confirmationId: idMatch?.[1] ?? null,
      confirmationSnippet: confirmMatch?.[0] ?? null,
      verifiedAt: Date.now(),
      resultingUrl
    };
    app.submissionEvidence = evidence;
    app.state = evidence.verified ? 'SUBMITTED' : 'CONFIRMATION_PENDING';
    app.updatedAt = Date.now();
    this.save();
    return app;
  }

  public getDashboardSummary(): CareerDashboardSummary {
    return {
      totalJobsDiscovered: this.data.jobs.length,
      strongMatches: this.data.jobs.filter((j) => j.matchTier === 'strong').length,
      applicationsInProgress: this.data.applications.filter((a) => a.state === 'IN_PROGRESS' || a.state === 'READY').length,
      pendingUserQuestions: this.data.questions.filter((q) => q.answeredValue === null).length,
      applicationsAwaitingApproval: this.data.applications.filter((a) => a.state === 'READY_FOR_REVIEW').length,
      confirmedSubmissions: this.data.applications.filter((a) => a.state === 'SUBMITTED').length,
      failedApplications: this.data.applications.filter((a) => a.state === 'FAILED').length
    };
  }

  public listApplications(): JobApplicationRecord[] {
    return this.data.applications;
  }

  public listPendingQuestions(): PendingQuestion[] {
    return this.data.questions.filter((q) => q.answeredValue === null);
  }
}

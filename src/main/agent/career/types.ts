export type FieldProvenance =
  | 'resume_extracted'
  | 'resume_derived'
  | 'user_provided'
  | 'user_confirmed'
  | 'user_corrected'
  | 'unavailable'
  | 'requires_clarification';

export interface ExtractedField<T> {
  value: T | null;
  provenance: FieldProvenance;
  confidence: number;
  sourceSnippet?: string;
}

export interface ResumeProfile {
  id: string;
  originalFilename: string;
  mimeType: string;
  sha256: string;
  uploadedAt: number;
  updatedAt: number;
  rawTextLength: number;
  fullName: ExtractedField<string>;
  email: ExtractedField<string>;
  phone: ExtractedField<string>;
  location: ExtractedField<string>;
  githubUrl: ExtractedField<string>;
  linkedinUrl: ExtractedField<string>;
  portfolioUrl: ExtractedField<string>;
  degree: ExtractedField<string>;
  university: ExtractedField<string>;
  graduationYear: ExtractedField<string>;
  cgpaOrPercentage: ExtractedField<string>;
  skills: string[];
  programmingLanguages: string[];
  frameworks: string[];
  projects: string[];
  internships: string[];
  employmentHistory: string[];
  certifications: string[];
  achievements: string[];
  confirmedDefaults: Record<string, string>;
}

export interface JobSearchPreferences {
  rawQuery: string;
  titles: string[];
  locations: string[];
  workMode: 'remote' | 'hybrid' | 'onsite' | 'any';
  experienceMinYears: number | null;
  experienceMaxYears: number | null;
  technologies: string[];
  employmentType: 'full_time' | 'internship' | 'contract' | 'any';
  excludedCompanies: string[];
  salaryExpectation: string | null;
  requiresVisaSponsorship: boolean | null;
}

export type JobMatchTier = 'strong' | 'potential' | 'weak' | 'ineligible' | 'unknown';

export interface JobListing {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: 'remote' | 'hybrid' | 'onsite' | 'unknown';
  employmentType: 'full_time' | 'internship' | 'contract' | 'unknown';
  experienceRequirement: string | null;
  requiredMinYears: number | null;
  source: string;
  originalUrl: string;
  applicationUrl: string;
  description: string;
  requiredSkills: string[];
  discoveredAt: number;
  matchScore: number;
  matchTier: JobMatchTier;
  matchingSkills: string[];
  missingQualifications: string[];
  eligibilityStatus: 'eligible' | 'ineligible' | 'unknown';
  dedupeKey: string;
}

export type ApplicationState =
  | 'DISCOVERED'
  | 'MATCHED'
  | 'ELIGIBILITY_CHECKED'
  | 'READY'
  | 'IN_PROGRESS'
  | 'NEEDS_USER_INPUT'
  | 'READY_FOR_REVIEW'
  | 'SUBMITTED'
  | 'CONFIRMATION_PENDING'
  | 'FAILED'
  | 'EXPIRED'
  | 'REJECTED_BY_USER';

export interface ApplicationFieldMapping {
  fieldKey: string;
  label: string;
  required: boolean;
  value: string | null;
  provenance: FieldProvenance;
  isLegalDeclaration: boolean;
}

export type QuestionCategory =
  | 'notice_period'
  | 'salary_expectation'
  | 'relocation'
  | 'work_authorization'
  | 'visa_sponsorship'
  | 'years_of_experience'
  | 'employment_status'
  | 'joining_date'
  | 'technology_experience'
  | 'legal_declaration'
  | 'custom';

export interface PendingQuestion {
  id: string;
  applicationId: string;
  employer: string;
  role: string;
  fieldKey: string;
  category: QuestionCategory;
  questionText: string;
  options: string[];
  allowFreeText: boolean;
  answeredValue: string | null;
  savedAsReusable: boolean;
  createdAt: number;
  answeredAt: number | null;
}

export interface SubmissionEvidence {
  verified: boolean;
  confirmationId: string | null;
  confirmationSnippet: string | null;
  verifiedAt: number;
  resultingUrl: string;
}

export interface JobApplicationRecord {
  id: string;
  job: JobListing;
  resumeId: string;
  state: ApplicationState;
  fieldMappings: ApplicationFieldMapping[];
  pendingQuestionIds: string[];
  userApprovedForSubmission: boolean;
  approvalTimestamp: number | null;
  submissionAttempted: boolean;
  submissionEvidence: SubmissionEvidence | null;
  handoffReason: 'captcha' | 'mfa' | 'login_required' | null;
  error: string | null;
  dedupeKey: string;
  createdAt: number;
  updatedAt: number;
}

export interface CareerDashboardSummary {
  totalJobsDiscovered: number;
  strongMatches: number;
  applicationsInProgress: number;
  pendingUserQuestions: number;
  applicationsAwaitingApproval: number;
  confirmedSubmissions: number;
  failedApplications: number;
}

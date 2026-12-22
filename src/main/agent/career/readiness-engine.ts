import crypto from 'node:crypto';
import type { ApplicationFieldMapping } from './types';

export type ReadinessState =
  | 'DISCOVERED'
  | 'INSPECTING'
  | 'INSPECTED'
  | 'NEEDS_PROFILE_INFORMATION'
  | 'NEEDS_USER_ANSWERS'
  | 'NEEDS_RESUME'
  | 'READY_FOR_REVIEW'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'SUBMITTING'
  | 'SUBMITTED_VERIFIED'
  | 'SUBMITTED_UNVERIFIED'
  | 'UNCERTAIN'
  | 'BLOCKED'
  | 'FAILED'
  | 'CANCELLED';

export type AnswerCategory =
  | 'resume_supported'
  | 'profile_verified'
  | 'derived_needs_confirmation'
  | 'unknown'
  | 'sensitive_or_legal';

export interface ProposedFieldAnswer {
  fieldKey: string;
  label: string;
  proposedValue: string | null;
  category: AnswerCategory;
  needsClarification: boolean;
  requiresUserApproval: boolean;
  reusable: boolean;
  safeToAutofill: boolean;
}

export interface ApplicationReadinessReport {
  state: ReadinessState;
  completeFields: string[];
  missingFields: string[];
  uncertainFields: string[];
  legalDeclarations: string[];
  resumeUploadRequired: boolean;
  resumeProvided: boolean;
  authChallenge: 'captcha' | 'mfa' | 'login_required' | null;
  reasons: string[];
  answers: ProposedFieldAnswer[];
  note: string;
}

export interface ApprovalSnapshot {
  applicationId: string;
  employer: string;
  role: string;
  applicationUrl: string;
  resumeSha256: string | null;
  answers: Array<{ fieldKey: string; value: string | null }>;
}

export interface SafeFillPlan {
  autofill: Array<{ fieldKey: string; label: string; value: string }>;
  leaveUntouched: Array<{ fieldKey: string; label: string; reason: string }>;
  blockedByChallenge: 'captcha' | 'mfa' | 'login_required' | null;
  autoClickSubmitAllowed: false;
}

const ALLOWED_TRANSITIONS: Record<ReadinessState, ReadonlySet<ReadinessState>> = {
  DISCOVERED: new Set(['INSPECTING', 'BLOCKED', 'CANCELLED']),
  INSPECTING: new Set(['INSPECTED', 'BLOCKED', 'FAILED', 'CANCELLED']),
  INSPECTED: new Set(['NEEDS_PROFILE_INFORMATION', 'NEEDS_USER_ANSWERS', 'NEEDS_RESUME', 'READY_FOR_REVIEW', 'BLOCKED', 'CANCELLED']),
  NEEDS_PROFILE_INFORMATION: new Set(['READY_FOR_REVIEW', 'NEEDS_USER_ANSWERS', 'NEEDS_RESUME', 'BLOCKED', 'CANCELLED']),
  NEEDS_USER_ANSWERS: new Set(['READY_FOR_REVIEW', 'NEEDS_RESUME', 'NEEDS_PROFILE_INFORMATION', 'BLOCKED', 'CANCELLED']),
  NEEDS_RESUME: new Set(['READY_FOR_REVIEW', 'NEEDS_USER_ANSWERS', 'BLOCKED', 'CANCELLED']),
  READY_FOR_REVIEW: new Set(['AWAITING_APPROVAL', 'NEEDS_USER_ANSWERS', 'CANCELLED']),
  AWAITING_APPROVAL: new Set(['APPROVED', 'READY_FOR_REVIEW', 'NEEDS_USER_ANSWERS', 'CANCELLED']),
  APPROVED: new Set(['SUBMITTING', 'READY_FOR_REVIEW', 'CANCELLED']),
  SUBMITTING: new Set(['SUBMITTED_VERIFIED', 'SUBMITTED_UNVERIFIED', 'UNCERTAIN', 'FAILED']),
  SUBMITTED_VERIFIED: new Set([]),
  SUBMITTED_UNVERIFIED: new Set(['SUBMITTED_VERIFIED', 'UNCERTAIN']),
  UNCERTAIN: new Set(['SUBMITTED_VERIFIED', 'FAILED']),
  BLOCKED: new Set(['INSPECTING', 'READY_FOR_REVIEW', 'CANCELLED']),
  FAILED: new Set(['INSPECTING', 'READY_FOR_REVIEW', 'CANCELLED']),
  CANCELLED: new Set([])
};

export function canTransitionReadinessState(from: ReadinessState, to: ReadinessState): boolean {
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

export function classifyAnswerProvenance(mapping: ApplicationFieldMapping): ProposedFieldAnswer {
  if (mapping.isLegalDeclaration) {
    return {
      fieldKey: mapping.fieldKey,
      label: mapping.label,
      proposedValue: null,
      category: 'sensitive_or_legal',
      needsClarification: mapping.required,
      requiresUserApproval: true,
      reusable: false,
      safeToAutofill: false
    };
  }
  if (!mapping.value) {
    return {
      fieldKey: mapping.fieldKey,
      label: mapping.label,
      proposedValue: null,
      category: 'unknown',
      needsClarification: mapping.required,
      requiresUserApproval: mapping.required,
      reusable: false,
      safeToAutofill: false
    };
  }
  if (mapping.provenance === 'resume_derived' || mapping.provenance === 'resume_extracted') {
    return {
      fieldKey: mapping.fieldKey,
      label: mapping.label,
      proposedValue: mapping.value,
      category: 'resume_supported',
      needsClarification: false,
      requiresUserApproval: false,
      reusable: true,
      safeToAutofill: true
    };
  }
  if (mapping.provenance === 'user_confirmed' || mapping.provenance === 'user_corrected' || mapping.provenance === 'user_provided') {
    return {
      fieldKey: mapping.fieldKey,
      label: mapping.label,
      proposedValue: mapping.value,
      category: 'profile_verified',
      needsClarification: false,
      requiresUserApproval: false,
      reusable: mapping.provenance !== 'user_provided',
      safeToAutofill: true
    };
  }
  return {
    fieldKey: mapping.fieldKey,
    label: mapping.label,
    proposedValue: mapping.value,
    category: 'derived_needs_confirmation',
    needsClarification: true,
    requiresUserApproval: true,
    reusable: false,
    safeToAutofill: false
  };
}

export function buildApplicationReadinessReport(params: {
  mappings: ApplicationFieldMapping[];
  resumeUploadRequired: boolean;
  resumeProvided: boolean;
  authChallenge: 'captcha' | 'mfa' | 'login_required' | null;
}): ApplicationReadinessReport {
  const answers = params.mappings.map(classifyAnswerProvenance);
  const completeFields: string[] = [];
  const missingFields: string[] = [];
  const uncertainFields: string[] = [];
  const legalDeclarations: string[] = [];
  const reasons: string[] = [];

  for (const a of answers) {
    if (a.category === 'sensitive_or_legal') {
      legalDeclarations.push(a.label);
    } else if (a.category === 'unknown') {
      if (a.needsClarification) missingFields.push(a.label);
    } else if (a.category === 'derived_needs_confirmation') {
      uncertainFields.push(a.label);
    } else {
      completeFields.push(a.label);
    }
  }

  let state: ReadinessState = 'READY_FOR_REVIEW';
  if (params.authChallenge) {
    state = 'BLOCKED';
    reasons.push(`Authentication/challenge handoff required: ${params.authChallenge}.`);
  } else if (params.resumeUploadRequired && !params.resumeProvided) {
    state = 'NEEDS_RESUME';
    reasons.push('Resume file upload is required before review.');
  } else if (missingFields.length > 0 || legalDeclarations.length > 0) {
    state = 'NEEDS_USER_ANSWERS';
    if (missingFields.length > 0) reasons.push(`Missing required fields: ${missingFields.join(', ')}.`);
    if (legalDeclarations.length > 0) reasons.push(`Manual confirmation required for legal declaration(s): ${legalDeclarations.join(', ')}.`);
  } else if (uncertainFields.length > 0) {
    state = 'NEEDS_PROFILE_INFORMATION';
    reasons.push(`Confirmation required for derived field(s): ${uncertainFields.join(', ')}.`);
  } else {
    reasons.push('All required fields prepared and ready for explicit human review before submission.');
  }

  return {
    state,
    completeFields,
    missingFields,
    uncertainFields,
    legalDeclarations,
    resumeUploadRequired: params.resumeUploadRequired,
    resumeProvided: params.resumeProvided,
    authChallenge: params.authChallenge,
    reasons,
    answers,
    note: 'Readiness reflects form-completion status only, never interview or offer probability.'
  };
}

export function computeApprovalSnapshotHash(snapshot: ApprovalSnapshot): string {
  const sortedAnswers = [...snapshot.answers]
    .sort((a, b) => a.fieldKey.localeCompare(b.fieldKey))
    .map((x) => `${x.fieldKey}=${x.value ?? ''}`);
  const canonical = JSON.stringify({
    applicationId: snapshot.applicationId,
    employer: snapshot.employer,
    role: snapshot.role,
    applicationUrl: snapshot.applicationUrl,
    resumeSha256: snapshot.resumeSha256 ?? '',
    answers: sortedAnswers
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function isApprovalStillValid(approvedHash: string | null, currentSnapshot: ApprovalSnapshot): boolean {
  if (!approvedHash) return false;
  return approvedHash === computeApprovalSnapshotHash(currentSnapshot);
}

export function buildSafeFillPlan(
  mappings: ApplicationFieldMapping[],
  challenge: 'captcha' | 'mfa' | 'login_required' | null
): SafeFillPlan {
  if (challenge) {
    return {
      autofill: [],
      leaveUntouched: mappings.map((m) => ({
        fieldKey: m.fieldKey,
        label: m.label,
        reason: `Paused for user handoff (${challenge}).`
      })),
      blockedByChallenge: challenge,
      autoClickSubmitAllowed: false
    };
  }
  const autofill: SafeFillPlan['autofill'] = [];
  const leaveUntouched: SafeFillPlan['leaveUntouched'] = [];
  for (const m of mappings) {
    const classified = classifyAnswerProvenance(m);
    if (classified.safeToAutofill && classified.proposedValue !== null) {
      autofill.push({ fieldKey: m.fieldKey, label: m.label, value: classified.proposedValue });
    } else {
      leaveUntouched.push({
        fieldKey: m.fieldKey,
        label: m.label,
        reason:
          classified.category === 'sensitive_or_legal'
            ? 'Legal/sensitive declaration requires manual user action.'
            : 'Missing or unconfirmed value; requires user input.'
      });
    }
  }
  return {
    autofill,
    leaveUntouched,
    blockedByChallenge: null,
    autoClickSubmitAllowed: false
  };
}

export function redactSensitiveCareerLog(payload: {
  applicationId: string;
  employer: string;
  state: ReadinessState;
  fieldCount: number;
  answers?: Record<string, unknown>;
  email?: string;
  phone?: string;
}): Record<string, unknown> {
  return {
    applicationId: payload.applicationId,
    employer: payload.employer,
    state: payload.state,
    fieldCount: payload.fieldCount,
    answersRedacted: true,
    piiRedacted: true
  };
}

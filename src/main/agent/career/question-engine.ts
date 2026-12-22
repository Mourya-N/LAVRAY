import crypto from 'node:crypto';
import type {
  ApplicationFieldMapping,
  PendingQuestion,
  QuestionCategory,
  ResumeProfile
} from './types';

export interface FormFieldDescriptor {
  fieldKey: string;
  label: string;
  required: boolean;
  isLegalDeclaration?: boolean;
}

const QUESTION_TEMPLATES: Record<QuestionCategory, { text: (label: string) => string; options: string[] }> = {
  notice_period: {
    text: () => 'What is your current notice period?',
    options: ['Immediate', '15 days', '30 days', '60 days', '90 days', 'Other']
  },
  salary_expectation: {
    text: () => 'What are your salary expectations?',
    options: ['Negotiable', 'As per company standards', 'Other']
  },
  relocation: {
    text: () => 'Are you willing to relocate for this role?',
    options: ['Yes', 'No', 'Open to discussing']
  },
  work_authorization: {
    text: () => 'Are you legally authorized to work in the job location?',
    options: ['Yes', 'No']
  },
  visa_sponsorship: {
    text: () => 'Do you require work visa sponsorship?',
    options: ['Yes', 'No']
  },
  years_of_experience: {
    text: () => 'How many years of professional experience do you have?',
    options: ['0 (Fresher / New Grad)', '1 year', '2 years', '3+ years', 'Other']
  },
  employment_status: {
    text: () => 'What is your current employment status?',
    options: ['Student / Final Year', 'Employed', 'Available Immediately', 'Other']
  },
  joining_date: {
    text: () => 'What is your preferred joining date?',
    options: ['Immediate', 'Within 30 days', 'After graduation', 'Other']
  },
  technology_experience: {
    text: (label) => `Do you have experience with: ${label}?`,
    options: ['Yes', 'No', 'Basic / Academic only']
  },
  legal_declaration: {
    text: (label) => `Please confirm this legal declaration directly: ${label}`,
    options: []
  },
  custom: {
    text: (label) => label,
    options: []
  }
};

export function classifyQuestionCategory(label: string, isLegalDeclaration = false): QuestionCategory {
  if (isLegalDeclaration || /\b(criminal|felony|disability|veteran|gender|race|ethnicity|declaration|certify)\b/i.test(label)) {
    return 'legal_declaration';
  }
  if (/\bnotice\s+period\b/i.test(label)) return 'notice_period';
  if (/\bsalary|compensation|ctc|expected\s+pay\b/i.test(label)) return 'salary_expectation';
  if (/\brelocat/i.test(label)) return 'relocation';
  if (/\bvisa|sponsor/i.test(label)) return 'visa_sponsorship';
  if (/\bauthoriz(?:ed|ation)\s+to\s+work|work\s+permit\b/i.test(label)) return 'work_authorization';
  if (/\byears?\s+of\s+(?:professional\s+)?experience\b/i.test(label)) return 'years_of_experience';
  if (/\bemployment\s+status|currently\s+employed\b/i.test(label)) return 'employment_status';
  if (/\bjoining\s+date|start\s+date|availab(?:le|ility)\b/i.test(label)) return 'joining_date';
  if (/\bexperience\s+with\b/i.test(label)) return 'technology_experience';
  return 'custom';
}

export function mapFormFieldsFromResume(
  fields: FormFieldDescriptor[],
  resume: ResumeProfile
): { mappings: ApplicationFieldMapping[]; missingFields: FormFieldDescriptor[] } {
  const mappings: ApplicationFieldMapping[] = [];
  const missingFields: FormFieldDescriptor[] = [];

  for (const f of fields) {
    const key = f.fieldKey.toLowerCase();
    const label = f.label.toLowerCase();
    const isLegal = Boolean(f.isLegalDeclaration) || classifyQuestionCategory(f.label, f.isLegalDeclaration) === 'legal_declaration';

    // Never auto-answer legal declarations without explicit user confirmation
    if (isLegal) {
      mappings.push({
        fieldKey: f.fieldKey,
        label: f.label,
        required: f.required,
        value: null,
        provenance: 'requires_clarification',
        isLegalDeclaration: true
      });
      if (f.required) missingFields.push(f);
      continue;
    }

    let val: string | null = null;
    let provenance: ApplicationFieldMapping['provenance'] = 'unavailable';

    if (/\b(full[_ ]?name|^name$)\b/.test(key) || /\bfull name\b/.test(label)) {
      val = resume.fullName.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/email/.test(key) || /email/.test(label)) {
      val = resume.email.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/phone|mobile/.test(key) || /phone|mobile/.test(label)) {
      val = resume.phone.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/location|city/.test(key) || /location|city/.test(label)) {
      val = resume.location.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/github/.test(key) || /github/.test(label)) {
      val = resume.githubUrl.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/linkedin/.test(key) || /linkedin/.test(label)) {
      val = resume.linkedinUrl.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/portfolio|website/.test(key) || /portfolio|website/.test(label)) {
      val = resume.portfolioUrl.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/degree|education/.test(key) || /degree|education/.test(label)) {
      val = resume.degree.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/university|college/.test(key) || /university|college/.test(label)) {
      val = resume.university.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (/grad/.test(key) || /graduation/.test(label)) {
      val = resume.graduationYear.value;
      provenance = val ? 'resume_derived' : 'unavailable';
    } else if (resume.confirmedDefaults[f.fieldKey]) {
      val = resume.confirmedDefaults[f.fieldKey];
      provenance = 'user_confirmed';
    }

    mappings.push({
      fieldKey: f.fieldKey,
      label: f.label,
      required: f.required,
      value: val,
      provenance: val ? provenance : f.required ? 'requires_clarification' : 'unavailable',
      isLegalDeclaration: false
    });
    if (!val && f.required) {
      missingFields.push(f);
    }
  }

  return { mappings, missingFields };
}

export function createPendingQuestion(
  applicationId: string,
  employer: string,
  role: string,
  field: FormFieldDescriptor
): PendingQuestion {
  const category = classifyQuestionCategory(field.label, field.isLegalDeclaration);
  const tpl = QUESTION_TEMPLATES[category];
  return {
    id: `q_${crypto.randomUUID().slice(0, 8)}`,
    applicationId,
    employer,
    role,
    fieldKey: field.fieldKey,
    category,
    questionText: tpl.text(field.label),
    options: tpl.options,
    allowFreeText: true,
    answeredValue: null,
    savedAsReusable: false,
    createdAt: Date.now(),
    answeredAt: null
  };
}

export function parseNaturalUserAnswer(
  rawAnswer: string,
  category: QuestionCategory
): { value: string; valid: boolean; ambiguous?: boolean; clarificationPrompt?: string } {
  const text = rawAnswer.trim();
  if (!text) return { value: '', valid: false };
  if (category === 'notice_period') {
    const m = text.match(/(\d+\s*(?:days?|weeks?|months?)|immediate)/i);
    return { value: m ? m[1] : text, valid: true };
  }
  if (category === 'salary_expectation') {
    const explicit = text.match(/(\d+(?:\.\d+)?\s*(?:lpa|lakhs?|cr|inr|usd|\$|eur|€|gbp|£|k\b)(?:\s*(?:per\s+annum|pa|\/yr|annual|monthly))?)/i);
    if (explicit) return { value: explicit[1].trim(), valid: true };
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      return {
        value: text,
        valid: false,
        ambiguous: true,
        clarificationPrompt: 'Please specify currency and period (e.g., "8 LPA" or "$120,000/year").'
      };
    }
    return { value: text, valid: true };
  }
  return { value: text, valid: true };
}

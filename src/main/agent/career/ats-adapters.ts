import type { FormFieldDescriptor } from './question-engine';

export type AtsPlatform = 'greenhouse' | 'lever' | 'ashby' | 'workday' | 'generic';

export interface DiscoveredFormField extends FormFieldDescriptor {
  inputType: 'text' | 'email' | 'tel' | 'url' | 'file' | 'select' | 'radio' | 'checkbox' | 'textarea';
  nameAttr?: string;
}

export function detectAtsPlatform(url: string, html = ''): AtsPlatform {
  const u = url.toLowerCase();
  const h = html.toLowerCase();
  if (/greenhouse\.io|boards\.greenhouse|gh_jid=/.test(u) || h.includes('grnhse_app')) return 'greenhouse';
  if (/jobs\.lever\.co|api\.lever\.co/.test(u) || h.includes('lever-application')) return 'lever';
  if (/ashbyhq\.com/.test(u) || h.includes('ashby-application')) return 'ashby';
  if (/myworkdayjobs\.com|workday\.com/.test(u) || h.includes('data-automation-id="apply"')) return 'workday';
  return 'generic';
}

export function detectAuthOrChallenge(text: string, url: string): 'captcha' | 'mfa' | 'login_required' | null {
  const combined = `${url}\n${text}`.toLowerCase();
  if (/\b(recaptcha|hcaptcha|turnstile|verify you are human|captcha)\b/.test(combined)) return 'captcha';
  if (/\b(two[- ]factor|2fa|multi[- ]factor|one[- ]time passcode|verification code sent)\b/.test(combined)) return 'mfa';
  if (/\b(sign in to apply|log in to continue|login required|create an account to apply)\b/.test(combined)) return 'login_required';
  return null;
}

export function detectSubmissionStatus(
  pageText: string
): 'submitted_verified' | 'submitted_unverified' | 'uncertain' | 'failed' {
  const t = pageText.toLowerCase();
  if (/\b(error submitting|submission failed|please fix the errors|required field missing)\b/.test(t)) {
    return 'failed';
  }
  if (/\b(thank you for applying|application submitted|application received|confirmation\s*(?:id|number|#))\b/.test(t)) {
    return 'submitted_verified';
  }
  if (/\b(processing your application|please wait|submitting)\b/.test(t)) {
    return 'uncertain';
  }
  return 'submitted_unverified';
}

/**
 * Semantic HTML form-field discovery grounded in <label>, aria-label, placeholder, and input type
 * (avoids brittle employer-specific CSS selectors).
 */
export function extractSemanticFormFields(html: string): DiscoveredFormField[] {
  const fields: DiscoveredFormField[] = [];
  const labelByFor = new Map<string, string>();

  for (const m of html.matchAll(/<label[^>]*for=["']([^"']+)["'][^>]*>([\s\S]*?)<\/label>/gi)) {
    const clean = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean) labelByFor.set(m[1], clean);
  }

  for (const m of html.matchAll(/<(input|select|textarea)([^>]*)>/gi)) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const typeMatch = attrs.match(/type=["']([^"']+)["']/i);
    const rawType = (typeMatch?.[1] ?? (tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : 'text')).toLowerCase();
    if (['hidden', 'submit', 'button', 'reset'].includes(rawType)) continue;

    const idMatch = attrs.match(/id=["']([^"']+)["']/i);
    const nameMatch = attrs.match(/name=["']([^"']+)["']/i);
    const ariaMatch = attrs.match(/aria-label=["']([^"']+)["']/i);
    const placeholderMatch = attrs.match(/placeholder=["']([^"']+)["']/i);
    const required = /\brequired\b/i.test(attrs) || /aria-required=["']true["']/i.test(attrs);

    const fieldKey = nameMatch?.[1] ?? idMatch?.[1] ?? `field_${fields.length + 1}`;
    const label =
      (idMatch && labelByFor.get(idMatch[1])) ||
      ariaMatch?.[1] ||
      placeholderMatch?.[1] ||
      fieldKey;

    const allowedTypes = new Set(['text', 'email', 'tel', 'url', 'file', 'select', 'radio', 'checkbox', 'textarea']);
    const inputType = (allowedTypes.has(rawType) ? rawType : 'text') as DiscoveredFormField['inputType'];

    fields.push({
      fieldKey,
      label: label.replace(/\*/g, '').trim(),
      required,
      inputType,
      nameAttr: nameMatch?.[1],
      isLegalDeclaration: /\b(criminal|felony|disability|veteran|declaration|certify)\b/i.test(label)
    });
  }

  return fields;
}

export interface ApplicationPageInspection {
  url: string;
  atsPlatform: AtsPlatform;
  fields: DiscoveredFormField[];
  requiredCount: number;
  optionalCount: number;
  fileUploadFields: string[];
  selectCount: number;
  radioOrCheckboxCount: number;
  customDropdownCount: number;
  conditionalSectionsDetected: boolean;
  legalDeclarations: string[];
  consentRequired: boolean;
  authChallenge: 'captcha' | 'mfa' | 'login_required' | null;
  submitControlDetected: boolean;
  inspectedAt: number;
}

export function inspectApplicationPageHtml(url: string, html: string): ApplicationPageInspection {
  const atsPlatform = detectAtsPlatform(url, html);
  const fields = extractSemanticFormFields(html);
  const textOnly = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, ' ');
  const authChallenge = detectAuthOrChallenge(textOnly, url);
  const customDropdownCount = (html.match(/<[a-z0-9-]+[^>]+(?:role=["']combobox["']|aria-haspopup=["']listbox["'])[^>]*>/gi) ?? []).length;
  const conditionalSectionsDetected = /\b(data-depends-on|data-conditional|if yes,\s*please|show-if)\b/i.test(html);
  const consentRequired = /\b(privacy policy|i agree|i consent|terms of service)\b/i.test(textOnly);
  const submitControlDetected = /<(?:button|input)[^>]*(?:type=["']submit["']|submit\s+application|apply\s+now)/i.test(html);

  return {
    url,
    atsPlatform,
    fields,
    requiredCount: fields.filter((f) => f.required).length,
    optionalCount: fields.filter((f) => !f.required).length,
    fileUploadFields: fields.filter((f) => f.inputType === 'file').map((f) => f.label),
    selectCount: fields.filter((f) => f.inputType === 'select').length,
    radioOrCheckboxCount: fields.filter((f) => f.inputType === 'radio' || f.inputType === 'checkbox').length,
    customDropdownCount,
    conditionalSectionsDetected,
    legalDeclarations: fields.filter((f) => f.isLegalDeclaration).map((f) => f.label),
    consentRequired,
    authChallenge,
    submitControlDetected,
    inspectedAt: Date.now()
  };
}

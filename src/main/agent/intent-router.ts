import type { AgentMode } from '@shared/types';

export type UserIntentKind = 'information' | 'research' | 'browser_action' | 'ambiguous';

export interface IntentRouteResult {
  intent: UserIntentKind;
  confidence: number;
  reason: string;
  requiresToolCall: boolean;
}

export interface ToolCallValidationResult {
  valid: boolean;
  reason?: string;
}

const READ_ONLY_RESEARCH_TOOLS = new Set([
  'read_page',
  'extract_page_text',
  'search_web',
  'search_history',
  'compare_tabs',
  'get_open_tabs',
  'list_tabs',
  'list_bookmarks'
]);

const NON_IDEMPOTENT_TOOLS = new Set([
  'click_element',
  'click',
  'type_text',
  'fill_form',
  'submit_form',
  'submit_payment',
  'delete_data',
  'delete_bookmark',
  'close_tab',
  'export_cookies',
  'send_message'
]);

const BROWSER_ACTION_VERBS =
  /\b(open|navigate|go\s+to|visit|load|click|press|tap|type|enter|fill|submit|scroll|close|switch\s+to|pin|mute|unmute|bookmark|group|organize\s+tabs?|search\s+(?:my\s+)?(?:browser\s+)?history|find\s+(?:the\s+)?(?:button|input|link|element|selector)|read\s+(?:this|the)(?:\s+active)?\s+(?:page|tab)|extract\s+(?:text|links|data)\s+from|compare\s+(?:all\s+)?(?:open\s+)?(?:browser\s+)?tabs?|recover\s+selector|execute\s+browser\s+task)\b/i;

const RESEARCH_SIGNALS =
  /\b(search\s+(?:for|the\s+web|online)|look\s+up|research|verify|cite|sources?|latest|current|recent|today|compare\s+(?:specs?|versions?|benchmarks?)|what\s+is\s+the\s+(?:port|timeout|limit|version|difference|price|status)|according\s+to)\b/i;

const AMBIGUOUS_SIGNALS =
  /^(do\s+it|fix\s+it|handle\s+that|go\s+ahead|update\s+it|clean\s+up|make\s+it\s+better|change\s+the\s+setting|submit|delete|send|pay)\b[.!?]?$/i;

const PROSE_ACTION_DESCRIPTION =
  /\b(i\s+(?:will|'ll|can|would|am\s+going\s+to)\s+(?:navigate|open|click|type|fill|submit|extract|read|search|compare|find|switch|bookmark|close)|let\s+me\s+(?:navigate|open|click|type|fill|extract|read|search|compare|find)|to\s+do\s+this,\s+call|you\s+can\s+click|here\s+is\s+how\s+to\s+(?:navigate|click|open))\b/i;

const NON_BROWSER_INFO_SIGNALS =
  /\b(explain|define|what\s+is\s+(?:a|an)\s+|how\s+does\s+.*\s+work|write\s+(?:a|an)\s+(?:function|poem|email|essay|sql)|translate|calculate|solve|summarize\s+this\s+concept|difference\s+between\s+.*\s+and\s+.*\s+in\s+general)\b/i;

export function classifyUserIntent(rawPrompt: string, mode: AgentMode): IntentRouteResult {
  const prompt = rawPrompt.trim();
  if (!prompt || prompt.length < 3 || AMBIGUOUS_SIGNALS.test(prompt)) {
    return {
      intent: 'ambiguous',
      confidence: 0.85,
      reason: 'Request lacks a concrete target or action; clarification required.',
      requiresToolCall: false
    };
  }

  // If the prompt explicitly names an active browser action with a concrete target
  const hasBrowserAction = BROWSER_ACTION_VERBS.test(prompt);
  const hasConcreteBrowserTarget =
    /https?:\/\/|\btab\b|\bpage\b|\bbutton\b|\binput\b|\bform\b|\bselector\b|#[a-z0-9_-]+|\bhistory\b|\bbookmark|\burl\b|\bwebsite\b|\blink\b/i.test(
      prompt
    );

  if (hasBrowserAction && hasConcreteBrowserTarget) {
    if (mode === 'ask') {
      return {
        intent: 'research',
        confidence: 0.78,
        reason: 'Browser action requested while in ASK mode; downgraded to read-only inspection or clarification.',
        requiresToolCall: false
      };
    }
    return {
      intent: 'browser_action',
      confidence: 0.92,
      reason: 'Explicit browser action verb paired with concrete browser/DOM target.',
      requiresToolCall: true
    };
  }

  if (NON_BROWSER_INFO_SIGNALS.test(prompt) && !RESEARCH_SIGNALS.test(prompt)) {
    return {
      intent: 'information',
      confidence: 0.88,
      reason: 'Conceptual/informational request requiring no browser action.',
      requiresToolCall: false
    };
  }

  if (RESEARCH_SIGNALS.test(prompt)) {
    return {
      intent: 'research',
      confidence: 0.84,
      reason: 'Evidence-seeking or verification query.',
      requiresToolCall: false
    };
  }

  if (hasBrowserAction && mode !== 'ask') {
    return {
      intent: 'browser_action',
      confidence: 0.72,
      reason: 'Browser action verb detected in interactive agent mode.',
      requiresToolCall: true
    };
  }

  return {
    intent: 'information',
    confidence: 0.65,
    reason: 'General informational request; no browser tool required.',
    requiresToolCall: false
  };
}

export function filterToolsForMode<T extends { name?: string; function?: { name: string } }>(
  tools: T[],
  mode: AgentMode
): T[] {
  const getName = (t: T): string => t.function?.name ?? t.name ?? '';
  if (mode === 'ask') {
    return tools.filter((t) => READ_ONLY_RESEARCH_TOOLS.has(getName(t)));
  }
  if (mode === 'assist') {
    return tools.filter((t) => {
      const name = getName(t);
      return !['submit_payment', 'delete_data', 'export_cookies'].includes(name);
    });
  }
  return tools;
}

export function detectDescribedActionWithoutToolCall(
  responseText: string,
  intent: UserIntentKind,
  toolCallCount: number
): boolean {
  if (toolCallCount > 0 || intent !== 'browser_action') return false;
  return PROSE_ACTION_DESCRIPTION.test(responseText) || responseText.trim().length > 0;
}

export function validateStructuredToolCall(
  call: { name: string; args?: unknown },
  allowedToolNames: Set<string>
): ToolCallValidationResult {
  if (!call || typeof call.name !== 'string' || !call.name.trim()) {
    return { valid: false, reason: 'Missing or empty tool name.' };
  }
  if (!allowedToolNames.has(call.name)) {
    return { valid: false, reason: `Tool "${call.name}" is not registered or not permitted in current mode.` };
  }
  if (call.args !== undefined && (typeof call.args !== 'object' || call.args === null || Array.isArray(call.args))) {
    return { valid: false, reason: `Tool "${call.name}" arguments must be a JSON object.` };
  }
  return { valid: true };
}

export function isSafeToRetryTool(toolName: string, priorAttemptMayHaveExecuted: boolean): boolean {
  if (!priorAttemptMayHaveExecuted) return true;
  return !NON_IDEMPOTENT_TOOLS.has(toolName);
}

export function buildBoundedToolRecoveryPrompt(originalPrompt: string, failureReason: string): string {
  return [
    'Previous response did not invoke an authorized structured tool call.',
    `Reason: ${failureReason}`,
    'Call the appropriate registered tool directly using structured tool calling (do not reply with prose describing the action).',
    `Original request: ${originalPrompt}`
  ].join('\n');
}

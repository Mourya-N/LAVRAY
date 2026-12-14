export type ToolFailureKind =
  | 'element_not_found'
  | 'navigation_error'
  | 'timeout'
  | 'invalid_args'
  | 'permission_denied'
  | 'api_unavailable'
  | 'unknown';

export interface FailureClassification {
  kind: ToolFailureKind;
  retryable: boolean;
  maxRetries: number;
  backoffMs: number;
  recoveryHint: string;
}

export function classifyToolFailure(errorMessage?: string | null): FailureClassification {
  const msg = (errorMessage ?? '').toLowerCase();
  if (/not found|no node|stale|missing element|selector/.test(msg)) {
    return {
      kind: 'element_not_found',
      retryable: false,
      maxRetries: 0,
      backoffMs: 0,
      recoveryHint: 'Do not repeat the same selector. Call find_element or read_page to refresh DOM/accessibility targets.'
    };
  }
  if (/err_name_not_resolved|err_connection|err_blocked|net::err|navigation|dns|unreachable/.test(msg)) {
    return {
      kind: 'navigation_error',
      retryable: false,
      maxRetries: 0,
      backoffMs: 0,
      recoveryHint: 'Navigation failed. Verify URL via lavray_search or report the exact network error honestly without inventing page content.'
    };
  }
  if (/timeout|timed out|abort/.test(msg)) {
    return {
      kind: 'timeout',
      retryable: true,
      maxRetries: 2,
      backoffMs: 400,
      recoveryHint: 'Operation timed out. Retry once with narrower scope or report timeout if it persists.'
    };
  }
  if (/invalid|schema|required|validation|missing parameter/.test(msg)) {
    return {
      kind: 'invalid_args',
      retryable: false,
      maxRetries: 1,
      backoffMs: 0,
      recoveryHint: 'Tool arguments failed schema validation. Fix argument types/fields before retrying.'
    };
  }
  if (/permission|denied|blocked|confirm|sensitive|forbidden|unauthorized/.test(msg)) {
    return {
      kind: 'permission_denied',
      retryable: false,
      maxRetries: 0,
      backoffMs: 0,
      recoveryHint: 'Blocked by permission or confirmation policy. Ask the user or stop cleanly.'
    };
  }
  if (/unavailable|not configured|unreachable|503|502/.test(msg)) {
    return {
      kind: 'api_unavailable',
      retryable: true,
      maxRetries: 1,
      backoffMs: 500,
      recoveryHint: 'Service unavailable. Report the unavailable dependency honestly if retry fails.'
    };
  }
  return {
    kind: 'unknown',
    retryable: true,
    maxRetries: 1,
    backoffMs: 250,
    recoveryHint: 'Inspect current page state with read_page or choose an alternate strategy.'
  };
}

export interface ActionSignature {
  toolName: string;
  argsKey: string;
  url: string;
  success: boolean;
  failureKind?: ToolFailureKind;
}

export interface LoopDetectionResult {
  stuck: boolean;
  reason?: string;
  recommendedAction?: 'retry_alternate_strategy' | 'backtrack' | 'replan' | 'abort';
}

export class RecoveryMonitor {
  private history: ActionSignature[] = [];
  private failedSelectors = new Map<string, number>();
  private urlVisits: string[] = [];
  private lastFailures = new Map<string, FailureClassification>();

  public record(sig: ActionSignature): void {
    this.history.push(sig);
    this.urlVisits.push(sig.url);

    if (!sig.success) {
      const key = `${sig.toolName}:${sig.argsKey}`;
      this.failedSelectors.set(key, (this.failedSelectors.get(key) ?? 0) + 1);
      if (sig.failureKind) {
        this.lastFailures.set(key, {
          kind: sig.failureKind,
          retryable: sig.failureKind === 'timeout' || sig.failureKind === 'api_unavailable',
          maxRetries: sig.failureKind === 'timeout' ? 2 : 0,
          backoffMs: 0,
          recoveryHint: ''
        });
      }
    }
  }

  public shouldBlockDuplicateFailure(toolName: string, argsKey: string): { block: boolean; reason?: string } {
    const key = `${toolName}:${argsKey}`;
    const count = this.failedSelectors.get(key) ?? 0;
    const prev = this.lastFailures.get(key);
    if (count >= 1 && prev && !prev.retryable) {
      return {
        block: true,
        reason: `Blocked duplicate non-retryable failed action ${toolName} (${prev.kind}). Use an alternate strategy.`
      };
    }
    if (count >= 2) {
      return {
        block: true,
        reason: `Blocked ${toolName} after ${count} failed attempts with identical arguments.`
      };
    }
    return { block: false };
  }

  public analyze(): LoopDetectionResult {
    const len = this.history.length;
    if (len < 3) return { stuck: false };

    // 1. Exact same tool + args repeated 3 times in a row
    const last3 = this.history.slice(-3);
    if (
      last3.every(
        (h) => h.toolName === last3[0].toolName && h.argsKey === last3[0].argsKey
      )
    ) {
      return {
        stuck: true,
        reason: `Repeated identical action "${last3[0].toolName}" 3 consecutive times`,
        recommendedAction: last3.every((h) => !h.success) ? 'retry_alternate_strategy' : 'replan'
      };
    }

    // 2. Repeated failed selector >= 3 times overall
    for (const [key, count] of this.failedSelectors.entries()) {
      if (count >= 3) {
        return {
          stuck: true,
          reason: `Target "${key}" failed ${count} times`,
          recommendedAction: 'replan'
        };
      }
    }

    // 3. Ping-pong navigation A -> B -> A -> B
    if (this.urlVisits.length >= 4) {
      const [u1, u2, u3, u4] = this.urlVisits.slice(-4);
      if (u1 !== u2 && u1 === u3 && u2 === u4) {
        return {
          stuck: true,
          reason: `Ping-pong navigation loop detected between ${u1} and ${u2}`,
          recommendedAction: 'backtrack'
        };
      }
    }

    // 4. 5 consecutive failures
    if (len >= 5 && this.history.slice(-5).every((h) => !h.success)) {
      return {
        stuck: true,
        reason: '5 consecutive tool failures with no progress',
        recommendedAction: 'abort'
      };
    }

    return { stuck: false };
  }

  public reset(): void {
    this.history = [];
    this.failedSelectors.clear();
    this.lastFailures.clear();
    this.urlVisits = [];
  }
}

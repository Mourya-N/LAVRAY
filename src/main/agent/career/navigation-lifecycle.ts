export type NavigationLifecycleState =
  | 'CREATED'
  | 'NAVIGATING'
  | 'REDIRECTING'
  | 'DOCUMENT_READY'
  | 'HYDRATING'
  | 'INSPECTABLE'
  | 'INSPECTED'
  | 'FAILED'
  | 'CANCELLED'
  | 'TIMED_OUT'
  | 'DESTROYED';

export const DEFAULT_MAX_CONCURRENT_INSPECTIONS = 2;

const ALLOWED_NAV_TRANSITIONS: Record<NavigationLifecycleState, ReadonlySet<NavigationLifecycleState>> = {
  CREATED: new Set(['NAVIGATING', 'CANCELLED', 'DESTROYED']),
  NAVIGATING: new Set(['REDIRECTING', 'DOCUMENT_READY', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'DESTROYED']),
  REDIRECTING: new Set(['REDIRECTING', 'DOCUMENT_READY', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'DESTROYED']),
  DOCUMENT_READY: new Set(['HYDRATING', 'INSPECTABLE', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'DESTROYED']),
  HYDRATING: new Set(['INSPECTABLE', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'DESTROYED']),
  INSPECTABLE: new Set(['INSPECTED', 'HYDRATING', 'FAILED', 'CANCELLED', 'DESTROYED']),
  INSPECTED: new Set(['DESTROYED']),
  FAILED: new Set(['DESTROYED']),
  CANCELLED: new Set(['DESTROYED']),
  TIMED_OUT: new Set(['DESTROYED']),
  DESTROYED: new Set([])
};

export function canTransitionNavigationState(
  from: NavigationLifecycleState,
  to: NavigationLifecycleState
): boolean {
  return ALLOWED_NAV_TRANSITIONS[from]?.has(to) ?? false;
}

export class NavigationStateMachine {
  private current: NavigationLifecycleState = 'CREATED';
  public readonly history: Array<{ state: NavigationLifecycleState; at: number; note?: string }> = [
    { state: 'CREATED', at: Date.now() }
  ];

  public get state(): NavigationLifecycleState {
    return this.current;
  }

  public transition(next: NavigationLifecycleState, note?: string): void {
    if (!canTransitionNavigationState(this.current, next)) {
      throw new Error(`Illegal navigation transition: ${this.current} -> ${next}`);
    }
    this.current = next;
    this.history.push({ state: next, at: Date.now(), ...(note ? { note } : {}) });
  }
}

export function isTransientRedirectAbort(errorMessage: string): boolean {
  return /ERR_ABORTED/i.test(errorMessage);
}

/**
 * Observable DOM hydration wait script (polls until readyState complete + form/app mounted or timeout).
 * Avoids relying on a single blind fixed sleep.
 */
export function buildHydrationWaitScript(maxWaitMs = 6000, pollMs = 150): string {
  return `new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      const fields = document.querySelectorAll('input:not([type="hidden"]), select, textarea, [role="combobox"]').length;
      const appMounted = Boolean(document.querySelector('#__next, #root, [data-reactroot], main form, form'));
      const ready = document.readyState === 'complete' && (fields > 0 || appMounted);
      if (ready || Date.now() - start >= ${Math.max(500, Math.floor(maxWaitMs))}) {
        resolve({ ready, fields, appMounted, readyState: document.readyState, waitedMs: Date.now() - start });
        return;
      }
      setTimeout(check, ${Math.max(50, Math.floor(pollMs))});
    };
    check();
  })`;
}

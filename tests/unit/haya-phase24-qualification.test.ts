import { describe, expect, it } from 'vitest';
import {
  buildHydrationWaitScript,
  canTransitionNavigationState,
  computeCanonicalFormIdentity,
  isFormIdentityUnchanged,
  isTransientRedirectAbort,
  NavigationStateMachine,
  type RenderedDomSnapshot
} from '../../src/main/agent/career';

describe('HAYA Phase 24 — Navigation Lifecycle, Isolation & Extended Form Identity', () => {
  it('enforces deterministic navigation lifecycle state transitions and blocks reuse of DESTROYED', () => {
    const sm = new NavigationStateMachine();
    expect(sm.state).toBe('CREATED');
    sm.transition('NAVIGATING');
    sm.transition('REDIRECTING', 'https://example.org/redirect');
    sm.transition('DOCUMENT_READY');
    sm.transition('HYDRATING');
    sm.transition('INSPECTABLE');
    sm.transition('INSPECTED');
    sm.transition('DESTROYED');
    expect(sm.state).toBe('DESTROYED');

    expect(() => sm.transition('NAVIGATING')).toThrow(/Illegal navigation transition/);
    expect(canTransitionNavigationState('NAVIGATING', 'INSPECTED')).toBe(false);
    expect(canTransitionNavigationState('DESTROYED', 'CREATED')).toBe(false);
  });

  it('distinguishes transient redirect aborts from permanent errors and builds observable hydration wait script', () => {
    expect(isTransientRedirectAbort("ERR_ABORTED (-3) loading 'https://www.cloudflare.com/careers/jobs/'")).toBe(true);
    expect(isTransientRedirectAbort('ERR_NAME_NOT_RESOLVED')).toBe(false);

    const script = buildHydrationWaitScript(4000, 100);
    expect(script).toContain("document.readyState === 'complete'");
    expect(script).toContain('setTimeout(check');
  });

  it('invalidates canonical form identity when employer, jobId, or formAction changes', () => {
    const snap: RenderedDomSnapshot = {
      url: 'https://boards.greenhouse.io/acme/jobs/1',
      title: 'Apply',
      readyState: 'complete',
      hydrated: true,
      fields: [],
      stepLabel: 'Step 1',
      authChallenge: null,
      capturedAt: Date.now()
    };
    const base = computeCanonicalFormIdentity(snap, 'greenhouse', {
      employer: 'Acme',
      jobId: '101',
      formAction: 'https://boards.greenhouse.io/submit'
    });
    expect(
      isFormIdentityUnchanged(base.formHash, snap, 'greenhouse', {
        employer: 'Acme',
        jobId: '101',
        formAction: 'https://boards.greenhouse.io/submit'
      })
    ).toBe(true);
    expect(
      isFormIdentityUnchanged(base.formHash, snap, 'greenhouse', {
        employer: 'OtherCorp',
        jobId: '101',
        formAction: 'https://boards.greenhouse.io/submit'
      })
    ).toBe(false);
    expect(
      isFormIdentityUnchanged(base.formHash, snap, 'greenhouse', {
        employer: 'Acme',
        jobId: '202',
        formAction: 'https://boards.greenhouse.io/submit'
      })
    ).toBe(false);
    expect(
      isFormIdentityUnchanged(base.formHash, snap, 'greenhouse', {
        employer: 'Acme',
        jobId: '101',
        formAction: 'https://evil.example/steal'
      })
    ).toBe(false);
  });
});

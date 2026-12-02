import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startCloudServer } from '../../src/backend/api/server';
import { loadBackendConfig } from '../../src/backend/config';
import type { CloudAuthSession, CloudOAuthProviderInfo, CloudUser } from '../../src/shared/types';

describe('LAVRAY Account OAuth Sign-In / Sign-Up (Google, Microsoft, GitHub)', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const baseConfig = loadBackendConfig();
    const config = {
      ...baseConfig,
      port: 0,
      host: '127.0.0.1',
      nodeEnv: 'test' as const,
      jwtSecret: 'test-jwt-secret-lavray-oauth-account-32chars',
      rateLimitPerMinute: 1000,
      authRateLimitPerMinute: 1000,
      oauth: {
        ...baseConfig.oauth,
        allowMockOAuth: true
      }
    };
    const started = await startCloudServer({ config });
    baseUrl = `http://127.0.0.1:${started.port}`;
    closeServer = started.stop;
  });

  afterAll(async () => {
    await closeServer();
  });

  it('lists Google, Microsoft, and GitHub OAuth providers', async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/oauth/providers`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { providers: CloudOAuthProviderInfo[] };
    expect(body.providers.map((p) => p.provider)).toEqual(['google', 'microsoft', 'github']);
    expect(body.providers.every((p) => p.configured)).toBe(true);
  });

  it('rejects non-loopback redirectUri to prevent open redirects', async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/auth/oauth/google/start?redirectUri=${encodeURIComponent('https://evil.example/cb')}`,
      { redirect: 'manual' }
    );
    expect(res.status).toBe(400);
  });

  it.each(['google', 'microsoft', 'github'] as const)(
    'creates and signs into a LAVRAY Account via %s OAuth and enforces single-use exchange codes',
    async (provider) => {
      const loopbackRedirect = 'http://127.0.0.1:54321/callback';
      const startRes = await fetch(
        `${baseUrl}/api/v1/auth/oauth/${provider}/start?redirectUri=${encodeURIComponent(loopbackRedirect)}&deviceId=dev-${provider}-1&deviceName=TestMac`,
        { redirect: 'manual' }
      );
      expect(startRes.status).toBe(302);
      const consentUrl = new URL(startRes.headers.get('location')!);
      const state = consentUrl.searchParams.get('state');
      expect(state).toBeTruthy();

      const consentRes = await fetch(consentUrl.toString());
      expect(consentRes.status).toBe(200);
      const consentHtml = await consentRes.text();
      expect(consentHtml).toContain('Continue with');

      const email = `oauth-${provider}@lavray.test`;
      const cbRes = await fetch(
        `${baseUrl}/api/v1/auth/oauth/${provider}/callback?state=${encodeURIComponent(state!)}&code=dev_mock_code&mock_email=${encodeURIComponent(email)}&mock_name=${encodeURIComponent(`${provider} User`)}`,
        { redirect: 'manual' }
      );
      expect(cbRes.status).toBe(302);
      const finalRedirect = new URL(cbRes.headers.get('location')!);
      expect(finalRedirect.origin).toBe('http://127.0.0.1:54321');
      const exchangeCode = finalRedirect.searchParams.get('code');
      expect(exchangeCode).toBeTruthy();

      const exchangeRes = await fetch(`${baseUrl}/api/v1/auth/oauth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: exchangeCode })
      });
      expect(exchangeRes.status).toBe(200);
      const session = (await exchangeRes.json()) as CloudAuthSession;
      expect(session.user.email).toBe(email);
      expect(session.user.emailVerified).toBe(true);
      expect(session.user.authProviders).toContain(provider);
      expect(session.accessToken).toBeTruthy();
      expect(session.refreshToken).toBeTruthy();

      // Single-use exchange code cannot be replayed
      const replayRes = await fetch(`${baseUrl}/api/v1/auth/oauth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: exchangeCode })
      });
      expect(replayRes.status).toBe(401);

      // /account/me returns the linked provider
      const meRes = await fetch(`${baseUrl}/api/v1/account/me`, {
        headers: { Authorization: `Bearer ${session.accessToken}` }
      });
      expect(meRes.status).toBe(200);
      const me = (await meRes.json()) as { user: CloudUser };
      expect(me.user.authProviders).toContain(provider);

      // Password login on an OAuth-only account is rejected cleanly
      const pwLoginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'SomePassword123!' })
      });
      expect(pwLoginRes.status).toBe(401);
    }
  );

  it('links multiple OAuth providers (Google + GitHub) to the same LAVRAY Account by verified email', async () => {
    const sharedEmail = 'shared-oauth@lavray.test';
    const loopbackRedirect = 'http://127.0.0.1:54322/callback';

    const runFlow = async (provider: 'google' | 'github') => {
      const startRes = await fetch(
        `${baseUrl}/api/v1/auth/oauth/${provider}/start?redirectUri=${encodeURIComponent(loopbackRedirect)}`,
        { redirect: 'manual' }
      );
      const state = new URL(startRes.headers.get('location')!).searchParams.get('state')!;
      const cbRes = await fetch(
        `${baseUrl}/api/v1/auth/oauth/${provider}/callback?state=${encodeURIComponent(state)}&code=dev_mock_code&mock_email=${encodeURIComponent(sharedEmail)}&mock_name=Shared+User`,
        { redirect: 'manual' }
      );
      const code = new URL(cbRes.headers.get('location')!).searchParams.get('code')!;
      const exRes = await fetch(`${baseUrl}/api/v1/auth/oauth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      return (await exRes.json()) as CloudAuthSession;
    };

    const googleSession = await runFlow('google');
    const githubSession = await runFlow('github');

    expect(githubSession.user.id).toBe(googleSession.user.id);
    expect(githubSession.user.authProviders).toEqual(expect.arrayContaining(['google', 'github']));
  });
});

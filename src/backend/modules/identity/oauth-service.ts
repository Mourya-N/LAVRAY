import { createHash, randomBytes } from 'node:crypto';
import type { CloudAuthSession, CloudOAuthProvider, CloudOAuthProviderInfo } from '@shared/types';
import type { BackendConfig } from '../../config';
import { AuthError, type IdentityService } from './identity-service';

interface PendingOAuthState {
  provider: CloudOAuthProvider;
  codeVerifier: string;
  redirectUri: string;
  callbackUrl: string;
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  appVersion?: string;
  expiresAt: number;
}

interface PendingOAuthExchange {
  session: CloudAuthSession;
  expiresAt: number;
}

export interface OAuthUserProfile {
  providerUserId: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  avatarUrl?: string | null;
}

interface OAuthProviderMeta {
  label: string;
  scopes: string;
  envHint: string;
}

const PROVIDER_META: Record<CloudOAuthProvider, OAuthProviderMeta> = {
  google: {
    label: 'Google',
    scopes: 'openid email profile',
    envHint: 'LAVRAY_GOOGLE_CLIENT_ID and LAVRAY_GOOGLE_CLIENT_SECRET'
  },
  microsoft: {
    label: 'Microsoft',
    scopes: 'openid email profile User.Read',
    envHint: 'LAVRAY_MICROSOFT_CLIENT_ID and LAVRAY_MICROSOFT_CLIENT_SECRET'
  },
  github: {
    label: 'GitHub',
    scopes: 'read:user user:email',
    envHint: 'LAVRAY_GITHUB_CLIENT_ID and LAVRAY_GITHUB_CLIENT_SECRET'
  }
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

function decodeJwtPayload(jwtToken?: string): Record<string, unknown> | null {
  if (!jwtToken) return null;
  const parts = jwtToken.split('.');
  if (parts.length < 2) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function isValidLoopbackRedirect(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== 'http:') return false;
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

export function parseOAuthProvider(raw: string): CloudOAuthProvider | null {
  if (raw === 'google' || raw === 'microsoft' || raw === 'github') return raw;
  return null;
}

export class OAuthService {
  private readonly pendingStates = new Map<string, PendingOAuthState>();
  private readonly pendingExchanges = new Map<string, PendingOAuthExchange>();

  constructor(
    private readonly config: BackendConfig,
    private readonly identity: IdentityService
  ) {}

  private pruneExpired(): void {
    const now = Date.now();
    for (const [key, item] of this.pendingStates.entries()) {
      if (item.expiresAt <= now) this.pendingStates.delete(key);
    }
    for (const [key, item] of this.pendingExchanges.entries()) {
      if (item.expiresAt <= now) this.pendingExchanges.delete(key);
    }
  }

  private getCredentials(provider: CloudOAuthProvider): { clientId: string | null; clientSecret: string | null } {
    return this.config.oauth[provider];
  }

  public isProviderConfigured(provider: CloudOAuthProvider): boolean {
    const creds = this.getCredentials(provider);
    return Boolean(creds.clientId && creds.clientSecret);
  }

  public listProviders(): CloudOAuthProviderInfo[] {
    return (['google', 'microsoft', 'github'] as CloudOAuthProvider[]).map((provider) => ({
      provider,
      label: PROVIDER_META[provider].label,
      configured: this.isProviderConfigured(provider) || this.config.oauth.allowMockOAuth
    }));
  }

  private getEndpoints(provider: CloudOAuthProvider): { authUrl: string; tokenUrl: string } {
    if (provider === 'google') {
      return {
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token'
      };
    }
    if (provider === 'microsoft') {
      const tenant = encodeURIComponent(this.config.oauth.microsoft.tenantId || 'common');
      return {
        authUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
        tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`
      };
    }
    return {
      authUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token'
    };
  }

  public startAuthorization(params: {
    provider: CloudOAuthProvider;
    redirectUri: string;
    publicBaseUrl: string;
    deviceId?: string;
    deviceName?: string;
    platform?: string;
    appVersion?: string;
  }): { redirectTo: string } {
    this.pruneExpired();

    if (!isValidLoopbackRedirect(params.redirectUri)) {
      throw new AuthError('Invalid loopback redirectUri', 400);
    }

    const creds = this.getCredentials(params.provider);
    const configured = Boolean(creds.clientId && creds.clientSecret);
    if (!configured && !this.config.oauth.allowMockOAuth) {
      throw new AuthError(
        `${PROVIDER_META[params.provider].label} OAuth is not configured on this backend. Set ${PROVIDER_META[params.provider].envHint}.`,
        501
      );
    }

    const state = toBase64Url(randomBytes(24));
    const codeVerifier = toBase64Url(randomBytes(32));
    const codeChallenge = toBase64Url(createHash('sha256').update(codeVerifier).digest());
    const baseUrl = (this.config.oauth.publicBaseUrl || params.publicBaseUrl).replace(/\/+$/, '');
    const callbackUrl = `${baseUrl}/api/v1/auth/oauth/${params.provider}/callback`;

    this.pendingStates.set(state, {
      provider: params.provider,
      codeVerifier,
      redirectUri: params.redirectUri,
      callbackUrl,
      deviceId: params.deviceId,
      deviceName: params.deviceName,
      platform: params.platform,
      appVersion: params.appVersion,
      expiresAt: Date.now() + 10 * 60 * 1000
    });

    if (!configured && this.config.oauth.allowMockOAuth) {
      return {
        redirectTo: `${baseUrl}/api/v1/auth/oauth/${params.provider}/dev-consent?state=${encodeURIComponent(state)}`
      };
    }

    const { authUrl } = this.getEndpoints(params.provider);
    const url = new URL(authUrl);
    url.searchParams.set('client_id', creds.clientId!);
    url.searchParams.set('redirect_uri', callbackUrl);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', PROVIDER_META[params.provider].scopes);
    url.searchParams.set('state', state);

    if (params.provider === 'google') {
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('access_type', 'offline');
      url.searchParams.set('prompt', 'select_account');
    } else if (params.provider === 'microsoft') {
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('prompt', 'select_account');
    }

    return { redirectTo: url.toString() };
  }

  public renderDevConsentHtml(provider: CloudOAuthProvider, state: string): string {
    if (!this.config.oauth.allowMockOAuth) {
      throw new AuthError('Dev OAuth consent is disabled', 403);
    }
    const pending = this.pendingStates.get(state);
    if (!pending || pending.provider !== provider || pending.expiresAt <= Date.now()) {
      throw new AuthError('Invalid or expired OAuth state', 400);
    }
    const label = escapeHtml(PROVIDER_META[provider].label);
    const safeState = escapeHtml(state);
    const safeProvider = escapeHtml(provider);
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>LAVRAY Dev OAuth — ${label}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #0f1117; color: #f3f4f6; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .card { width: 380px; background: #181b24; border: 1px solid #2b3040; border-radius: 16px; padding: 24px; box-sizing: border-box; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 13px; color: #9ca3af; margin: 0 0 18px; line-height: 1.45; }
    label { display: block; font-size: 12px; color: #cbd5e1; margin-bottom: 6px; }
    input { width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 8px; border: 1px solid #333a4d; background: #0f1117; color: #fff; margin-bottom: 14px; font-size: 13px; }
    button { width: 100%; padding: 10px 14px; border-radius: 10px; border: 0; background: #6366f1; color: #fff; font-weight: 600; cursor: pointer; font-size: 13px; }
  </style>
</head>
<body>
  <form class="card" method="GET" action="/api/v1/auth/oauth/${safeProvider}/callback">
    <h1>Continue with ${label} (Dev Mode)</h1>
    <p>Mock OAuth is enabled for local development. Enter an email and display name to sign in or create a LAVRAY Account.</p>
    <input type="hidden" name="state" value="${safeState}" />
    <input type="hidden" name="code" value="dev_mock_code" />
    <label for="email">Email</label>
    <input id="email" name="mock_email" type="email" required value="dev-${safeProvider}@lavray.app" />
    <label for="name">Display Name</label>
    <input id="name" name="mock_name" type="text" required value="${label} Dev User" />
    <button type="submit">Approve &amp; Continue to LAVRAY</button>
  </form>
</body>
</html>`;
  }

  public async handleCallback(params: {
    provider: CloudOAuthProvider;
    state: string;
    code?: string;
    error?: string;
    errorDescription?: string;
    mockEmail?: string;
    mockName?: string;
  }): Promise<{ redirectTo: string }> {
    this.pruneExpired();

    const pending = this.pendingStates.get(params.state);
    if (!pending || pending.provider !== params.provider || pending.expiresAt <= Date.now()) {
      throw new AuthError('Invalid or expired OAuth state', 400);
    }
    this.pendingStates.delete(params.state);

    const targetUrl = new URL(pending.redirectUri);
    if (params.error) {
      targetUrl.searchParams.set('error', params.errorDescription || params.error);
      return { redirectTo: targetUrl.toString() };
    }
    if (!params.code) {
      targetUrl.searchParams.set('error', 'Missing authorization code from provider');
      return { redirectTo: targetUrl.toString() };
    }

    try {
      let profile: OAuthUserProfile;
      if (params.code === 'dev_mock_code' && this.config.oauth.allowMockOAuth && !this.isProviderConfigured(params.provider)) {
        const cleanEmail = (params.mockEmail || `dev-${params.provider}@lavray.app`).trim().toLowerCase();
        profile = {
          providerUserId: `mock:${params.provider}:${cleanEmail}`,
          email: cleanEmail,
          emailVerified: true,
          displayName: params.mockName?.trim() || `${PROVIDER_META[params.provider].label} Dev User`,
          avatarUrl: null
        };
      } else {
        profile = await this.exchangeCodeForProfile(params.provider, params.code, pending);
      }

      const session = await this.identity.authenticateWithOAuth({
        provider: params.provider,
        providerUserId: profile.providerUserId,
        email: profile.email,
        emailVerified: profile.emailVerified,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        deviceId: pending.deviceId,
        deviceName: pending.deviceName,
        platform: pending.platform,
        appVersion: pending.appVersion
      });

      const exchangeCode = toBase64Url(randomBytes(24));
      this.pendingExchanges.set(exchangeCode, {
        session,
        expiresAt: Date.now() + 60 * 1000
      });
      targetUrl.searchParams.set('code', exchangeCode);
      return { redirectTo: targetUrl.toString() };
    } catch (err) {
      targetUrl.searchParams.set('error', err instanceof Error ? err.message : 'OAuth authentication failed');
      return { redirectTo: targetUrl.toString() };
    }
  }

  public exchangeOneTimeCode(code: string): CloudAuthSession {
    this.pruneExpired();
    const record = this.pendingExchanges.get(code);
    if (!record || record.expiresAt <= Date.now()) {
      this.pendingExchanges.delete(code);
      throw new AuthError('Invalid or expired OAuth exchange code', 401);
    }
    this.pendingExchanges.delete(code);
    return record.session;
  }

  private async exchangeCodeForProfile(
    provider: CloudOAuthProvider,
    code: string,
    pending: PendingOAuthState
  ): Promise<OAuthUserProfile> {
    const creds = this.getCredentials(provider);
    if (!creds.clientId || !creds.clientSecret) {
      throw new AuthError(`${PROVIDER_META[provider].label} OAuth is not configured`, 501);
    }

    const { tokenUrl } = this.getEndpoints(provider);
    const body = new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      code,
      redirect_uri: pending.callbackUrl
    });
    if (provider === 'google' || provider === 'microsoft') {
      body.set('grant_type', 'authorization_code');
      body.set('code_verifier', pending.codeVerifier);
    }

    const tokenRes = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: body.toString()
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      id_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new AuthError(
        tokenJson.error_description || tokenJson.error || `Failed to exchange ${PROVIDER_META[provider].label} OAuth token`,
        401
      );
    }

    return this.fetchProviderProfile(provider, tokenJson.access_token, tokenJson.id_token);
  }

  private async fetchProviderProfile(
    provider: CloudOAuthProvider,
    accessToken: string,
    idToken?: string
  ): Promise<OAuthUserProfile> {
    if (provider === 'google') {
      const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (!res.ok) throw new AuthError('Failed to fetch Google user profile', 401);
      const data = (await res.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      if (!data.sub || !data.email) throw new AuthError('Google profile missing id or email', 400);
      return {
        providerUserId: data.sub,
        email: data.email,
        emailVerified: Boolean(data.email_verified),
        displayName: data.name || data.email.split('@')[0],
        avatarUrl: data.picture ?? null
      };
    }

    if (provider === 'microsoft') {
      const res = await fetch('https://graph.microsoft.com/v1.0/me', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (!res.ok) throw new AuthError('Failed to fetch Microsoft user profile', 401);
      const data = (await res.json()) as {
        id?: string;
        mail?: string | null;
        userPrincipalName?: string | null;
        displayName?: string | null;
      };
      const claims = decodeJwtPayload(idToken);
      const email =
        data.mail?.trim() ||
        (typeof claims?.email === 'string' ? claims.email.trim() : '') ||
        (typeof claims?.preferred_username === 'string' ? claims.preferred_username.trim() : '') ||
        data.userPrincipalName?.trim() ||
        '';
      const providerUserId =
        data.id || (typeof claims?.oid === 'string' ? claims.oid : '') || (typeof claims?.sub === 'string' ? claims.sub : '');
      if (!providerUserId || !email) {
        throw new AuthError('Microsoft profile missing id or email', 400);
      }
      return {
        providerUserId,
        email,
        emailVerified: true,
        displayName: data.displayName || (typeof claims?.name === 'string' ? claims.name : email.split('@')[0]),
        avatarUrl: null
      };
    }

    // GitHub
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'LAVRAY-Backend'
    };
    const [userRes, emailsRes] = await Promise.all([
      fetch('https://api.github.com/user', { headers }),
      fetch('https://api.github.com/user/emails', { headers })
    ]);
    if (!userRes.ok) throw new AuthError('Failed to fetch GitHub user profile', 401);
    const ghUser = (await userRes.json()) as {
      id?: number;
      login?: string;
      name?: string | null;
      email?: string | null;
      avatar_url?: string | null;
    };
    let email = ghUser.email?.trim() || '';
    let emailVerified = false;
    if (emailsRes.ok) {
      const ghEmails = (await emailsRes.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const best =
        ghEmails.find((e) => e.primary && e.verified) ||
        ghEmails.find((e) => e.verified) ||
        ghEmails.find((e) => e.primary);
      if (best) {
        email = best.email.trim();
        emailVerified = Boolean(best.verified);
      }
    }
    if (!ghUser.id || !email) {
      throw new AuthError('GitHub profile missing id or verified email', 400);
    }
    return {
      providerUserId: String(ghUser.id),
      email,
      emailVerified,
      displayName: ghUser.name?.trim() || ghUser.login || email.split('@')[0],
      avatarUrl: ghUser.avatar_url ?? null
    };
  }
}

import { interpolateTemplate } from '../../shared/dev-workbench-utils';
import { SsrfGuard } from '../../backend/security/ssrf-guard';
import { redactHeaders } from '../cdp/dev-inspector';
import type { PlatformRepository } from '../db/repositories/platform-repo';
import type { SecretVault } from '../security/secrets';

export interface ApiSavedRequest {
  id: string;
  name: string;
  description?: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  url: string;
  headers: Record<string, string>;
  body?: string;
  authPreset?: 'none' | 'bearer' | 'basic';
  secretRefId?: string;
  updatedAt: number;
}

export interface ApiCollection {
  id: string;
  name: string;
  requests: ApiSavedRequest[];
}

export interface ApiHistoryEntry {
  id: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  sizeBytes: number;
  timestamp: number;
}

export interface ApiWorkbenchState {
  collections: ApiCollection[];
  environments: Record<string, Record<string, string>>;
  history: ApiHistoryEntry[];
  secretIds: string[];
}

export interface ExecuteApiRequestInput {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  url: string;
  headers?: Record<string, string>;
  secretHeaderRefs?: Record<string, string>;
  environmentName?: string;
  body?: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  allowLocalhost?: boolean;
}

export interface ExecuteApiRequestResult {
  ok: boolean;
  status: number;
  statusText: string;
  finalUrl: string;
  redirectCount: number;
  durationMs: number;
  sizeBytes: number;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
}

const MAX_REDIRECTS = 5;

export class ApiWorkbenchService {
  private readonly ssrfGuard = new SsrfGuard();

  constructor(
    private readonly repo: PlatformRepository,
    private readonly vault: SecretVault,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  private async validateTargetUrl(rawUrl: string, allowLocalhost: boolean): Promise<URL> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error('Invalid URL');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error(`Unsupported protocol: ${parsed.protocol} (only http/https allowed)`);
    }
    const validated = this.ssrfGuard.validateUrlSyntax(parsed.toString(), allowLocalhost);
    await this.ssrfGuard.validateResolvedHost(validated, { allowLocalhostForTest: allowLocalhost });
    return validated;
  }

  public async executeRequest(input: ExecuteApiRequestInput): Promise<ExecuteApiRequestResult> {
    const allowLocalhost = Boolean(input.allowLocalhost);
    const maxBytes = Math.min(2_097_152, Math.max(1024, input.maxResponseBytes ?? 524_288));
    const timeoutMs = Math.min(30_000, Math.max(500, input.timeoutMs ?? 12_000));

    // Resolve {{var}} environment variables & Vault secrets immediately before URL validation
    const envName = input.environmentName?.trim();
    const allEnvs = this.repo.getSetting<Record<string, Record<string, string>>>('dev.api.environments', { default: {} });
    const envVars = envName ? (allEnvs[envName] ?? {}) : {};
    const secretMap: Record<string, string> = {};
    for (const sid of this.vault.listApiSecretIds()) {
      const val = this.vault.getApiSecret(sid);
      if (val !== undefined) {
        secretMap[sid] = val;
        if (envName && sid.startsWith(`env:${envName}:`)) {
          secretMap[sid.slice(`env:${envName}:`.length)] = val;
        }
      }
    }

    const urlInterp = interpolateTemplate(input.url, envVars, secretMap);
    if (urlInterp.missingVars.length > 0) {
      throw new Error(`Unresolved URL variables: ${urlInterp.missingVars.join(', ')}`);
    }

    let currentUrl = (await this.validateTargetUrl(urlInterp.resolved, allowLocalhost)).toString();

    const initialOrigin = new URL(currentUrl).origin;
    const sensitiveHeaderKeys = new Set([
      'authorization',
      'proxy-authorization',
      'cookie',
      'x-api-key',
      ...Object.keys(input.secretHeaderRefs ?? {}).map((k) => k.toLowerCase())
    ]);

    const outboundHeaders: Record<string, string> = {};
    const assertSafeHeader = (k: string, v: string) => {
      if (/[\r\n\0]/.test(k) || /[\r\n\0]/.test(v) || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(k)) {
        throw new Error(`Invalid HTTP header rejected: ${k.replace(/[\r\n\0]/g, '')}`);
      }
    };
    for (const [hk, hv] of Object.entries(input.headers ?? {})) {
      const hInterp = interpolateTemplate(hv, envVars, secretMap);
      assertSafeHeader(hk, hInterp.resolved);
      outboundHeaders[hk] = hInterp.resolved;
    }
    if (input.secretHeaderRefs) {
      for (const [headerName, secretId] of Object.entries(input.secretHeaderRefs)) {
        const secretVal = this.vault.getApiSecret(secretId);
        if (secretVal) {
          assertSafeHeader(headerName, secretVal);
          outboundHeaders[headerName] = secretVal;
        }
      }
    }

    const bodyResolved =
      input.body !== undefined && input.method !== 'GET' && input.method !== 'HEAD'
        ? interpolateTemplate(input.body, envVars, secretMap).resolved
        : undefined;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const started = Date.now();
    let redirectCount = 0;

    try {
      let resp: Response;
      while (true) {
        resp = await this.fetchFn(currentUrl, {
          method: input.method,
          headers: outboundHeaders,
          body: bodyResolved,
          credentials: 'omit',
          redirect: 'manual',
          signal: ctrl.signal
        });

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) break;
          redirectCount += 1;
          if (redirectCount > MAX_REDIRECTS) {
            throw new Error(`Exceeded maximum redirect limit (${MAX_REDIRECTS})`);
          }
          const nextAbs = new URL(loc, currentUrl).toString();
          currentUrl = (await this.validateTargetUrl(nextAbs, allowLocalhost)).toString();
          // Security fix (IND-01): strip credentials & vault-injected secret headers on cross-origin redirects
          if (new URL(currentUrl).origin !== initialOrigin) {
            for (const key of Object.keys(outboundHeaders)) {
              if (sensitiveHeaderKeys.has(key.toLowerCase())) {
                delete outboundHeaders[key];
              }
            }
          }
          continue;
        }
        break;
      }

      // Stream-bound response body reading to prevent OOM
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      let truncated = false;

      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            if (totalBytes + value.byteLength > maxBytes) {
              const remaining = Math.max(0, maxBytes - totalBytes);
              if (remaining > 0) {
                chunks.push(value.subarray(0, remaining));
                totalBytes += remaining;
              }
              truncated = true;
              await reader.cancel();
              break;
            }
            chunks.push(value);
            totalBytes += value.byteLength;
          }
        } finally {
          reader.releaseLock();
        }
      } else {
        const text = await resp.text();
        const buf = Buffer.from(text, 'utf8');
        totalBytes = Math.min(buf.length, maxBytes);
        truncated = buf.length > maxBytes;
        chunks.push(buf.subarray(0, totalBytes));
      }

      const bodyText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
      const rawHeaders: Record<string, string> = {};
      resp.headers.forEach((v, k) => {
        rawHeaders[k] = v;
      });

      return {
        ok: resp.ok,
        status: resp.status,
        statusText: resp.statusText,
        finalUrl: currentUrl,
        redirectCount,
        durationMs: Date.now() - started,
        sizeBytes: totalBytes,
        headers: redactHeaders(rawHeaders),
        body: bodyText,
        truncated
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public getState(): ApiWorkbenchState {
    return {
      collections: this.repo.getSetting<ApiCollection[]>('dev.api.collections', []),
      environments: this.repo.getSetting<Record<string, Record<string, string>>>('dev.api.environments', {
        default: {}
      }),
      history: this.repo.getSetting<ApiHistoryEntry[]>('dev.api.history', []),
      secretIds: this.vault.listApiSecretIds()
    };
  }

  public saveState(patch: {
    collections?: ApiCollection[];
    environments?: Record<string, Record<string, string>>;
    history?: ApiHistoryEntry[];
  }): ApiWorkbenchState {
    if (patch.collections !== undefined) {
      // Strip any accidental plaintext Authorization/Cookie header values before persisting
      const sanitized = patch.collections.map((col) => ({
        ...col,
        requests: col.requests.map((r) => ({
          ...r,
          headers: redactHeaders(r.headers)
        }))
      }));
      this.repo.setSetting('dev.api.collections', sanitized);
    }
    if (patch.environments !== undefined) {
      this.repo.setSetting('dev.api.environments', patch.environments);
    }
    if (patch.history !== undefined) {
      this.repo.setSetting('dev.api.history', patch.history.slice(0, 100));
    }
    return this.getState();
  }
}

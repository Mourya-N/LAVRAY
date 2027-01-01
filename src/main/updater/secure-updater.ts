import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';

export type UpdateChannel = 'stable' | 'beta';

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'downloading'
  | 'verifying'
  | 'staged'
  | 'applying'
  | 'rolled_back'
  | 'error'
  | 'cancelled';

export interface SignedUpdateManifest {
  version: string;
  channel: UpdateChannel;
  platform: string;
  arch: string;
  url: string;
  sha512: string; // hex-encoded 128-char digest
  size: number;
  releaseDate: string;
  /** Optional ISO-8601 expiry timestamp covered by the Ed25519 signature (replay protection). */
  expiresAt?: string;
  minOsVersion?: string;
  notes?: string;
  keyId: string;
}

export interface UpdateManifestEnvelope {
  manifest: SignedUpdateManifest;
  signature: string; // base64-encoded Ed25519 signature over canonical manifest JSON
}

export interface UpdaterState {
  status: UpdaterStatus;
  currentVersion: string;
  previousVersion?: string;
  channel: UpdateChannel;
  lastCheckedAt?: string;
  availableManifest?: SignedUpdateManifest;
  downloadBytesReceived: number;
  downloadBytesTotal: number;
  stagedFilePath?: string;
  partialFilePath?: string;
  lastError?: string;
  rollbackReason?: string;
}

export interface SecureUpdaterConfig {
  /** Current running application semver string. */
  currentVersion: string;
  /** Release channel this build subscribes to. */
  channel: UpdateChannel;
  /** Target OS platform (defaults to process.platform). */
  platform?: string;
  /** Target CPU architecture (defaults to process.arch). */
  arch?: string;
  /** Trusted HTTPS URL for the signed manifest endpoint. */
  feedUrl: string;
  /** Pinned Ed25519 public keys keyed by keyId (PEM format). */
  trustedPublicKeys: Record<string, string>;
  /** Explicit list of revoked keyIds rejected even if still present in trustedPublicKeys. */
  revokedKeyIds?: string[];
  /** Explicit allowlist of permitted download origins (e.g. ["https://updates.lavray.app"]). */
  allowedOrigins: string[];
  /** Directory where updater state and staged packages are stored (isolated from user DB). */
  storageDir: string;
  /** Maximum allowed package size in bytes (default: 512 MiB). */
  maxPackageBytes?: number;
  /** Maximum allowed manifest JSON size in bytes (default: 256 KiB). */
  maxManifestBytes?: number;
  /** Minimum extra free disk space buffer in bytes (default: 64 MiB). */
  minFreeDiskBytes?: number;
  /** Request timeout in milliseconds (default: 30_000). */
  requestTimeoutMs?: number;
  /** Maximum HTTP redirects allowed (default: 5). */
  maxRedirects?: number;
  /**
   * Optional override for free disk space checks (used in unit tests).
   * Returns available bytes on the volume holding `storageDir`.
   */
  getFreeDiskBytes?: (dirPath: string) => number;
  /**
   * TEST-ONLY: allow http://127.0.0.1 / http://localhost URLs for local fixture tests.
   * Must NEVER be enabled in production.
   */
  allowInsecureTestLoopback?: boolean;
}

export class UpdaterError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'UpdaterError';
    this.code = code;
  }
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const SHA512_HEX_RE = /^[0-9a-f]{128}$/i;

export function parseSemver(version: string): ParsedSemver | null {
  if (typeof version !== 'string') return null;
  const trimmed = version.trim().replace(/^v/, '');
  const match = SEMVER_RE.exec(trimmed);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

/**
 * Returns >0 if a > b, 0 if a == b, <0 if a < b.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new UpdaterError('INVALID_SEMVER', `Invalid semver comparison: "${a}" vs "${b}"`);
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1; // release > prerelease
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) return Number(ai) - Number(bi);
    if (aNum) return -1;
    if (bNum) return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

/**
 * Produces deterministic canonical JSON for Ed25519 signing and verification.
 */
export function canonicalizeManifest(manifest: SignedUpdateManifest): string {
  const ordered: Record<string, unknown> = {
    arch: manifest.arch,
    channel: manifest.channel,
    ...(manifest.expiresAt !== undefined ? { expiresAt: manifest.expiresAt } : {}),
    keyId: manifest.keyId,
    ...(manifest.minOsVersion !== undefined ? { minOsVersion: manifest.minOsVersion } : {}),
    ...(manifest.notes !== undefined ? { notes: manifest.notes } : {}),
    platform: manifest.platform,
    releaseDate: manifest.releaseDate,
    sha512: manifest.sha512.toLowerCase(),
    size: manifest.size,
    url: manifest.url,
    version: manifest.version,
  };
  return JSON.stringify(ordered);
}

export function signUpdateManifest(
  manifest: SignedUpdateManifest,
  privateKeyPem: string
): UpdateManifestEnvelope {
  const payload = Buffer.from(canonicalizeManifest(manifest), 'utf8');
  const signature = crypto.sign(null, payload, privateKeyPem).toString('base64');
  return { manifest, signature };
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host === '::1') {
    return true;
  }
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (ipVersion === 6) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
      return true;
    }
    if (host.startsWith('::ffff:')) {
      const mapped = host.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrLoopbackHost(mapped);
      }
    }
  }
  return false;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

export function validateUpdateUrl(
  rawUrl: string,
  allowedOrigins: string[],
  allowInsecureTestLoopback: boolean
): URL {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new UpdaterError('INVALID_URL', 'Update URL is empty.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UpdaterError('INVALID_URL', `Malformed update URL: ${rawUrl}`);
  }
  if (parsed.username || parsed.password) {
    throw new UpdaterError('INVALID_URL', 'Update URL must not contain embedded credentials.');
  }

  const isTestLoopback = allowInsecureTestLoopback && isLoopbackHost(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(isTestLoopback && parsed.protocol === 'http:')) {
    throw new UpdaterError(
      'INSECURE_PROTOCOL',
      `Update URL must use HTTPS (got ${parsed.protocol}).`
    );
  }
  if (!isTestLoopback && isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new UpdaterError(
      'SSRF_BLOCKED',
      `Update URL target host is private/loopback and blocked: ${parsed.hostname}`
    );
  }
  if (allowedOrigins.length > 0 && !allowedOrigins.includes(parsed.origin)) {
    throw new UpdaterError(
      'UNTRUSTED_ORIGIN',
      `Update URL origin "${parsed.origin}" is not in allowedOrigins.`
    );
  }
  return parsed;
}

export function validateArchiveMagicBytes(filePath: string, expectedFileName?: string): void {
  const ext = path.extname(expectedFileName ?? filePath).toLowerCase();
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, header, 0, 8, 0);
    if (bytesRead === 0) {
      throw new UpdaterError('CORRUPTED_ARCHIVE', 'Downloaded update package is empty.');
    }
    if (ext === '.zip') {
      const isZip =
        bytesRead >= 4 &&
        header[0] === 0x50 &&
        header[1] === 0x4b &&
        header[2] === 0x03 &&
        header[3] === 0x04;
      if (!isZip) {
        throw new UpdaterError('CORRUPTED_ARCHIVE', 'ZIP archive failed magic-byte validation.');
      }
    } else if (ext === '.gz' || ext === '.tgz') {
      const isGzip = bytesRead >= 2 && header[0] === 0x1f && header[1] === 0x8b;
      if (!isGzip) {
        throw new UpdaterError('CORRUPTED_ARCHIVE', 'Gzip archive failed magic-byte validation.');
      }
    } else if (ext === '.appimage') {
      const isElf =
        bytesRead >= 4 &&
        header[0] === 0x7f &&
        header[1] === 0x45 &&
        header[2] === 0x4c &&
        header[3] === 0x46;
      if (!isElf) {
        throw new UpdaterError(
          'CORRUPTED_ARCHIVE',
          'AppImage package failed ELF magic-byte validation.'
        );
      }
    } else if (ext === '.dmg') {
      // UDIF DMG files carry a 512-byte 'koly' trailer at EOF when complete.
      const stat = fs.fstatSync(fd);
      if (stat.size < 512) {
        throw new UpdaterError('CORRUPTED_ARCHIVE', 'DMG image is too small to be valid.');
      }
      const trailer = Buffer.alloc(4);
      fs.readSync(fd, trailer, 0, 4, stat.size - 512);
      if (trailer.toString('ascii') !== 'koly') {
        throw new UpdaterError('CORRUPTED_ARCHIVE', 'DMG trailer missing valid koly signature.');
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

export class SecureUpdater {
  private readonly config: Required<
    Omit<SecureUpdaterConfig, 'getFreeDiskBytes' | 'allowInsecureTestLoopback'>
  > & {
    getFreeDiskBytes: (dirPath: string) => number;
    allowInsecureTestLoopback: boolean;
  };
  private readonly stateFilePath: string;
  private readonly stagingDir: string;
  private state: UpdaterState;
  private activeAbort: AbortController | null = null;

  constructor(config: SecureUpdaterConfig) {
    if (!parseSemver(config.currentVersion)) {
      throw new UpdaterError(
        'INVALID_SEMVER',
        `Invalid currentVersion: "${config.currentVersion}"`
      );
    }
    this.config = {
      currentVersion: config.currentVersion,
      channel: config.channel,
      platform: config.platform ?? process.platform,
      arch: config.arch ?? process.arch,
      feedUrl: config.feedUrl,
      trustedPublicKeys: { ...config.trustedPublicKeys },
      revokedKeyIds: config.revokedKeyIds ? [...config.revokedKeyIds] : [],
      allowedOrigins: [...config.allowedOrigins],
      storageDir: config.storageDir,
      maxPackageBytes: config.maxPackageBytes ?? 512 * 1024 * 1024,
      maxManifestBytes: config.maxManifestBytes ?? 256 * 1024,
      minFreeDiskBytes: config.minFreeDiskBytes ?? 64 * 1024 * 1024,
      requestTimeoutMs: config.requestTimeoutMs ?? 30_000,
      maxRedirects: config.maxRedirects ?? 5,
      getFreeDiskBytes:
        config.getFreeDiskBytes ??
        ((dirPath: string) => {
          const stat = fs.statfsSync(dirPath);
          return Number(stat.bavail) * Number(stat.bsize);
        }),
      allowInsecureTestLoopback: Boolean(config.allowInsecureTestLoopback),
    };

    fs.mkdirSync(this.config.storageDir, { recursive: true });
    this.stagingDir = path.join(this.config.storageDir, 'staging');
    fs.mkdirSync(this.stagingDir, { recursive: true });
    this.stateFilePath = path.join(this.config.storageDir, 'updater-state.json');

    this.state = this.loadAndRecoverState();
  }

  getState(): UpdaterState {
    return { ...this.state };
  }

  cancel(): void {
    if (!this.activeAbort) {
      return;
    }
    const controller = this.activeAbort;
    this.activeAbort = null;
    controller.abort();
    this.updateState({ status: 'cancelled' });
  }

  private loadAndRecoverState(): UpdaterState {
    const fallback: UpdaterState = {
      status: 'idle',
      currentVersion: this.config.currentVersion,
      channel: this.config.channel,
      downloadBytesReceived: 0,
      downloadBytesTotal: 0,
    };

    if (!fs.existsSync(this.stateFilePath)) {
      return fallback;
    }

    try {
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<UpdaterState>;
      const recovered: UpdaterState = {
        ...fallback,
        ...parsed,
        currentVersion: this.config.currentVersion,
        channel: this.config.channel,
      };

      // Crash recovery: if we crashed while checking or verifying, return cleanly.
      if (recovered.status === 'checking' || recovered.status === 'verifying') {
        recovered.status = 'idle';
      }
      // Crash recovery: if we crashed while applying an update and currentVersion
      // did not advance to the staged manifest version, record rollback state.
      if (
        recovered.status === 'applying' &&
        recovered.availableManifest &&
        compareSemver(this.config.currentVersion, recovered.availableManifest.version) < 0
      ) {
        recovered.status = 'rolled_back';
        recovered.rollbackReason = `Application restarted on ${this.config.currentVersion} before update ${recovered.availableManifest.version} completed.`;
      }
      // Crash recovery: if downloading was interrupted, preserve partial progress if file exists.
      if (recovered.status === 'downloading') {
        if (recovered.partialFilePath && fs.existsSync(recovered.partialFilePath)) {
          recovered.downloadBytesReceived = fs.statSync(recovered.partialFilePath).size;
          recovered.status = 'update_available';
        } else {
          recovered.downloadBytesReceived = 0;
          recovered.partialFilePath = undefined;
          recovered.status = 'idle';
        }
      }
      // If staged file went missing, clear staged metadata.
      if (
        recovered.status === 'staged' &&
        (!recovered.stagedFilePath || !fs.existsSync(recovered.stagedFilePath))
      ) {
        recovered.stagedFilePath = undefined;
        recovered.status = 'idle';
      }
      return recovered;
    } catch {
      return fallback;
    }
  }

  private persistState(): void {
    const tmpPath = `${this.stateFilePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.stateFilePath);
  }

  private updateState(patch: Partial<UpdaterState>): void {
    this.state = { ...this.state, ...patch };
    this.persistState();
  }

  /**
   * Verifies manifest envelope authenticity (Ed25519), schema, platform/arch/channel,
   * URL origin/protocol, and strict semver upgrade (blocks downgrades/replays).
   */
  verifyManifestEnvelope(envelope: unknown): SignedUpdateManifest {
    if (!envelope || typeof envelope !== 'object') {
      throw new UpdaterError('INVALID_MANIFEST', 'Manifest envelope must be a JSON object.');
    }
    const env = envelope as Partial<UpdateManifestEnvelope>;
    if (!env.manifest || typeof env.manifest !== 'object') {
      throw new UpdaterError('INVALID_MANIFEST', 'Manifest envelope missing "manifest" object.');
    }
    if (typeof env.signature !== 'string' || env.signature.trim().length === 0) {
      throw new UpdaterError('UNSIGNED_MANIFEST', 'Manifest envelope is missing Ed25519 signature.');
    }

    const m = env.manifest as SignedUpdateManifest;
    const requiredStrings: (keyof SignedUpdateManifest)[] = [
      'version',
      'channel',
      'platform',
      'arch',
      'url',
      'sha512',
      'releaseDate',
      'keyId',
    ];
    for (const key of requiredStrings) {
      if (typeof m[key] !== 'string' || (m[key] as string).trim().length === 0) {
        throw new UpdaterError('INVALID_MANIFEST', `Manifest missing valid string field "${key}".`);
      }
    }
    if (typeof m.size !== 'number' || !Number.isInteger(m.size) || m.size <= 0) {
      throw new UpdaterError('INVALID_MANIFEST', 'Manifest "size" must be a positive integer.');
    }
    if (m.size > this.config.maxPackageBytes) {
      throw new UpdaterError(
        'PACKAGE_TOO_LARGE',
        `Manifest package size (${m.size}) exceeds maxPackageBytes (${this.config.maxPackageBytes}).`
      );
    }
    if (!SHA512_HEX_RE.test(m.sha512)) {
      throw new UpdaterError('INVALID_MANIFEST', 'Manifest "sha512" must be a 128-character hex digest.');
    }
    if (!parseSemver(m.version)) {
      throw new UpdaterError('INVALID_SEMVER', `Manifest version is not valid semver: "${m.version}".`);
    }

    if (m.expiresAt !== undefined) {
      if (typeof m.expiresAt !== 'string' || Number.isNaN(Date.parse(m.expiresAt))) {
        throw new UpdaterError('INVALID_MANIFEST', 'Manifest "expiresAt" must be a valid ISO-8601 timestamp.');
      }
      if (Date.now() > Date.parse(m.expiresAt)) {
        throw new UpdaterError('MANIFEST_EXPIRED', `Signed update manifest expired at ${m.expiresAt}.`);
      }
    }

    if (this.config.revokedKeyIds.includes(m.keyId)) {
      throw new UpdaterError('REVOKED_SIGNING_KEY', `Signing keyId "${m.keyId}" has been revoked.`);
    }

    const publicKeyPem = this.config.trustedPublicKeys[m.keyId];
    if (!publicKeyPem) {
      throw new UpdaterError('UNKNOWN_SIGNING_KEY', `Unknown signing keyId "${m.keyId}".`);
    }

    let sigBytes: Buffer;
    try {
      sigBytes = Buffer.from(env.signature, 'base64');
    } catch {
      throw new UpdaterError('INVALID_SIGNATURE', 'Manifest signature is not valid base64.');
    }
    if (sigBytes.length !== 64) {
      throw new UpdaterError('INVALID_SIGNATURE', 'Ed25519 signature must be exactly 64 bytes.');
    }

    const canonicalPayload = Buffer.from(canonicalizeManifest(m), 'utf8');
    let valid = false;
    try {
      valid = crypto.verify(null, canonicalPayload, publicKeyPem, sigBytes);
    } catch {
      valid = false;
    }
    if (!valid) {
      throw new UpdaterError('INVALID_SIGNATURE', 'Manifest Ed25519 signature verification failed.');
    }

    // Channel, platform, arch matching
    if (m.channel !== this.config.channel) {
      throw new UpdaterError(
        'CHANNEL_MISMATCH',
        `Manifest channel "${m.channel}" does not match configured channel "${this.config.channel}".`
      );
    }
    if (m.platform !== this.config.platform || m.arch !== this.config.arch) {
      throw new UpdaterError(
        'PLATFORM_MISMATCH',
        `Manifest target ${m.platform}-${m.arch} does not match host ${this.config.platform}-${this.config.arch}.`
      );
    }

    // Validate download URL protocol, origin, and SSRF protections
    validateUpdateUrl(m.url, this.config.allowedOrigins, this.config.allowInsecureTestLoopback);

    // Return ONLY the canonically signed fields (never leak unauthenticated extra JSON keys)
    const verified: SignedUpdateManifest = {
      version: m.version,
      channel: m.channel,
      platform: m.platform,
      arch: m.arch,
      url: m.url,
      sha512: m.sha512.toLowerCase(),
      size: m.size,
      releaseDate: m.releaseDate,
      keyId: m.keyId,
      ...(m.expiresAt !== undefined ? { expiresAt: m.expiresAt } : {}),
      ...(m.minOsVersion !== undefined ? { minOsVersion: m.minOsVersion } : {}),
      ...(m.notes !== undefined ? { notes: m.notes } : {}),
    };
    return verified;
  }

  private async requestWithRedirects(
    rawUrl: string,
    headers: Record<string, string>,
    signal: AbortSignal,
    redirectCount = 0
  ): Promise<http.IncomingMessage> {
    const parsed = validateUpdateUrl(
      rawUrl,
      this.config.allowedOrigins,
      this.config.allowInsecureTestLoopback
    );
    const transport = parsed.protocol === 'https:' ? https : http;

    return new Promise<http.IncomingMessage>((resolve, reject) => {
      if (signal.aborted) {
        reject(new UpdaterError('CANCELLED', 'Update request was cancelled.'));
        return;
      }

      const req = transport.request(
        parsed,
        {
          method: 'GET',
          headers: {
            'User-Agent': `LAVRAY-Browser-Updater/${this.config.currentVersion}`,
            ...headers,
          },
          timeout: this.config.requestTimeoutMs,
        },
        (res) => {
          const code = res.statusCode ?? 0;
          if ([301, 302, 303, 307, 308].includes(code)) {
            res.resume();
            const location = res.headers.location;
            if (!location) {
              reject(new UpdaterError('INVALID_REDIRECT', `HTTP ${code} redirect missing Location header.`));
              return;
            }
            if (redirectCount >= this.config.maxRedirects) {
              reject(new UpdaterError('TOO_MANY_REDIRECTS', 'Exceeded maximum allowed redirects.'));
              return;
            }
            let nextUrl: string;
            try {
              nextUrl = new URL(location, parsed).toString();
            } catch {
              reject(new UpdaterError('INVALID_REDIRECT', `Invalid redirect location: ${location}`));
              return;
            }
            // Disallow HTTPS -> HTTP downgrade on redirects explicitly
            if (parsed.protocol === 'https:' && nextUrl.startsWith('http://')) {
              reject(new UpdaterError('INSECURE_REDIRECT', 'HTTPS-to-HTTP redirect downgrade blocked.'));
              return;
            }
            this.requestWithRedirects(nextUrl, headers, signal, redirectCount + 1).then(resolve, reject);
            return;
          }
          resolve(res);
        }
      );

      const onAbort = () => {
        req.destroy(new UpdaterError('CANCELLED', 'Update request was cancelled.'));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      req.on('close', () => {
        signal.removeEventListener('abort', onAbort);
      });
      req.on('timeout', () => {
        req.destroy(new UpdaterError('NETWORK_TIMEOUT', 'Update request timed out.'));
      });
      req.on('error', (err) => {
        if (err instanceof UpdaterError) {
          reject(err);
        } else {
          reject(new UpdaterError('NETWORK_ERROR', `Network error during update: ${err.message}`));
        }
      });

      req.end();
    });
  }

  /**
   * Fetches and cryptographically verifies the update manifest from the trusted main-process feedUrl.
   * Never accepts URLs or manifests from the renderer process.
   */
  async checkForUpdates(): Promise<SignedUpdateManifest | null> {
    if (this.activeAbort) {
      throw new UpdaterError('OPERATION_IN_PROGRESS', 'Another updater operation is already active.');
    }
    const controller = new AbortController();
    this.activeAbort = controller;
    const signal = controller.signal;
    this.updateState({ status: 'checking', lastError: undefined });

    try {
      const res = await this.requestWithRedirects(
        this.config.feedUrl,
        { Accept: 'application/json' },
        signal
      );

      if (res.statusCode !== 200) {
        res.resume();
        throw new UpdaterError('HTTP_ERROR', `Update server returned HTTP ${res.statusCode}.`);
      }

      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of res) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > this.config.maxManifestBytes) {
          throw new UpdaterError('MANIFEST_TOO_LARGE', 'Update manifest exceeded maximum allowed size.');
        }
        chunks.push(buf);
      }

      let envelope: unknown;
      try {
        envelope = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        throw new UpdaterError('INVALID_MANIFEST', 'Update manifest response is not valid JSON.');
      }

      const manifest = this.verifyManifestEnvelope(envelope);
      const cmp = compareSemver(manifest.version, this.config.currentVersion);
      if (cmp < 0) {
        throw new UpdaterError(
          'DOWNGRADE_BLOCKED',
          `Refusing downgrade from ${this.config.currentVersion} to ${manifest.version}.`
        );
      }
      if (cmp === 0) {
        this.updateState({
          status: 'up_to_date',
          lastCheckedAt: new Date().toISOString(),
          availableManifest: undefined,
        });
        return null;
      }

      this.updateState({
        status: 'update_available',
        lastCheckedAt: new Date().toISOString(),
        availableManifest: manifest,
        downloadBytesTotal: manifest.size,
      });
      return manifest;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof UpdaterError && err.code === 'CANCELLED') {
        this.updateState({ status: 'cancelled', lastError: msg });
      } else {
        this.updateState({ status: 'error', lastError: msg });
      }
      throw err;
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }

  /**
   * Downloads, resumes if interrupted, verifies SHA-512 + archive magic bytes, and stages
   * the package described by the currently verified manifest.
   */
  async downloadAndStage(
    onProgress?: (received: number, total: number) => void
  ): Promise<string> {
    if (this.activeAbort) {
      throw new UpdaterError('OPERATION_IN_PROGRESS', 'Another updater operation is already active.');
    }
    const manifest = this.state.availableManifest;
    if (!manifest) {
      throw new UpdaterError('NO_UPDATE_AVAILABLE', 'No verified update manifest is available to download.');
    }

    const freeBytes = this.config.getFreeDiskBytes(this.stagingDir);
    const requiredBytes = manifest.size + this.config.minFreeDiskBytes;
    if (freeBytes < requiredBytes) {
      const err = new UpdaterError(
        'INSUFFICIENT_DISK_SPACE',
        `Need at least ${requiredBytes} free bytes to stage update, found ${freeBytes}.`
      );
      this.updateState({ status: 'error', lastError: err.message });
      throw err;
    }

    const urlObj = new URL(manifest.url);
    const rawBase = path.basename(urlObj.pathname) || `lavray-${manifest.version}.bin`;
    const sanitized = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeFileName =
      sanitized === '' || sanitized === '.' || sanitized === '..'
        ? `lavray-${manifest.version}.bin`
        : sanitized;
    const partialPath = path.join(this.stagingDir, `${safeFileName}.part`);
    const finalPath = path.join(this.stagingDir, safeFileName);
    const resolvedStaging = path.resolve(this.stagingDir) + path.sep;
    if (
      !path.resolve(partialPath).startsWith(resolvedStaging) ||
      !path.resolve(finalPath).startsWith(resolvedStaging)
    ) {
      throw new UpdaterError('PATH_TRAVERSAL_BLOCKED', 'Resolved update path escaped staging directory.');
    }

    let existingBytes = 0;
    if (fs.existsSync(partialPath)) {
      existingBytes = fs.statSync(partialPath).size;
      if (existingBytes > manifest.size) {
        fs.rmSync(partialPath, { force: true });
        existingBytes = 0;
      }
    }

    const controller = new AbortController();
    this.activeAbort = controller;
    const signal = controller.signal;
    this.updateState({
      status: 'downloading',
      partialFilePath: partialPath,
      downloadBytesReceived: existingBytes,
      downloadBytesTotal: manifest.size,
      lastError: undefined,
    });

    try {
      const headers: Record<string, string> = {};
      if (existingBytes > 0) {
        headers.Range = `bytes=${existingBytes}-`;
      }

      const res = await this.requestWithRedirects(manifest.url, headers, signal);
      const statusCode = res.statusCode ?? 0;
      if (statusCode === 200 && existingBytes > 0) {
        // Server ignored Range header; restart cleanly from 0.
        fs.rmSync(partialPath, { force: true });
        existingBytes = 0;
      } else if (statusCode === 206 && existingBytes > 0) {
        const contentRange = String(res.headers['content-range'] ?? '');
        const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(contentRange);
        if (!match || Number(match[1]) !== existingBytes) {
          res.resume();
          throw new UpdaterError(
            'INVALID_CONTENT_RANGE',
            `Unexpected Content-Range "${contentRange}" for resume offset ${existingBytes}.`
          );
        }
      } else if (statusCode !== 200 && statusCode !== 206) {
        res.resume();
        throw new UpdaterError('HTTP_ERROR', `Package download returned HTTP ${statusCode}.`);
      }

      const writeStream = fs.createWriteStream(partialPath, {
        flags: existingBytes > 0 && statusCode === 206 ? 'a' : 'w',
        mode: 0o600,
      });

      let received = existingBytes;
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const fail = (e: Error) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          writeStream.destroy();
          reject(e);
        };
        const onAbort = () => {
          res.destroy();
          fail(new UpdaterError('CANCELLED', 'Update download was cancelled.'));
        };
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > manifest.size || received > this.config.maxPackageBytes) {
            res.destroy();
            fail(new UpdaterError('PACKAGE_TOO_LARGE', 'Downloaded bytes exceeded manifest size.'));
            return;
          }
          if (!writeStream.write(chunk)) {
            res.pause();
            writeStream.once('drain', () => res.resume());
          }
          if (onProgress) onProgress(received, manifest.size);
        });
        res.on('error', (err) => fail(new UpdaterError('NETWORK_ERROR', err.message)));
        res.on('aborted', () => fail(new UpdaterError('DOWNLOAD_INTERRUPTED', 'Download stream was interrupted.')));
        res.on('end', () => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          writeStream.end(() => resolve());
        });
        writeStream.on('error', (err) => fail(err));
      });

      this.updateState({ status: 'verifying', downloadBytesReceived: received });

      if (received !== manifest.size) {
        throw new UpdaterError(
          'SIZE_MISMATCH',
          `Downloaded size (${received}) does not match signed manifest size (${manifest.size}).`
        );
      }

      // Stream-hash the completed file with SHA-512
      const hash = crypto.createHash('sha512');
      await new Promise<void>((resolve, reject) => {
        const rs = fs.createReadStream(partialPath);
        rs.on('data', (chunk) => hash.update(chunk));
        rs.on('end', () => resolve());
        rs.on('error', reject);
      });
      const actualSha512 = hash.digest('hex').toLowerCase();
      if (actualSha512 !== manifest.sha512.toLowerCase()) {
        fs.rmSync(partialPath, { force: true });
        throw new UpdaterError(
          'CHECKSUM_MISMATCH',
          `SHA-512 verification failed (expected ${manifest.sha512.slice(0, 16)}…, got ${actualSha512.slice(0, 16)}…).`
        );
      }

      // Basic archive structure magic-byte verification (check against final filename extension)
      try {
        validateArchiveMagicBytes(partialPath, safeFileName);
      } catch (archiveErr) {
        fs.rmSync(partialPath, { force: true });
        throw archiveErr;
      }

      fs.renameSync(partialPath, finalPath);
      this.updateState({
        status: 'staged',
        stagedFilePath: finalPath,
        partialFilePath: undefined,
        downloadBytesReceived: manifest.size,
      });
      return finalPath;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof UpdaterError && err.code === 'CANCELLED') {
        this.updateState({ status: 'cancelled', lastError: msg });
      } else if (err instanceof UpdaterError && err.code === 'DOWNLOAD_INTERRUPTED') {
        // Keep partial file for resume!
        const partialSize = fs.existsSync(partialPath) ? fs.statSync(partialPath).size : 0;
        this.updateState({
          status: 'update_available',
          partialFilePath: partialPath,
          downloadBytesReceived: partialSize,
          lastError: msg,
        });
      } else {
        this.updateState({ status: 'error', lastError: msg });
      }
      throw err;
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }

  /**
   * Transitions a staged update into `applying` state so the host launcher/restart
   * can safely apply it, recording `previousVersion` for rollback recovery.
   */
  markApplying(): void {
    if (this.state.status !== 'staged' || !this.state.stagedFilePath || !fs.existsSync(this.state.stagedFilePath)) {
      throw new UpdaterError('NOT_STAGED', 'Cannot apply update before a verified package is staged.');
    }
    this.updateState({
      status: 'applying',
      previousVersion: this.config.currentVersion,
      lastError: undefined,
    });
  }

  /**
   * Explicit rollback helper used if a newly started version fails post-update health checks.
   */
  recordRollback(reason: string): void {
    this.updateState({
      status: 'rolled_back',
      rollbackReason: reason,
    });
  }
}

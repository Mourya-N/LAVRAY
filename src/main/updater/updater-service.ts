import path from 'node:path';
import {
  SecureUpdater,
  type SignedUpdateManifest,
  type UpdateChannel,
  type UpdaterState
} from './secure-updater';

export interface UpdaterServiceStatus {
  configured: boolean;
  reason?: string;
  state: UpdaterState;
}

export interface UpdaterServiceOptions {
  userDataDir: string;
  currentVersion: string;
  channel?: UpdateChannel;
  /** Main-process-only feed URL. Never supplied by renderer IPC. */
  feedUrl?: string;
  /** Main-process-only pinned Ed25519 public keys (SPKI PEM). Never supplied by renderer IPC. */
  trustedPublicKeys?: Record<string, string>;
  /** Main-process-only revoked keyIds. */
  revokedKeyIds?: string[];
  /** Main-process-only HTTPS origin allowlist. */
  allowedOrigins?: string[];
}

/**
 * Main-process owner of LAVRAY Browser's automatic update lifecycle.
 * Fails closed when production update hosting or pinned Ed25519 public keys
 * are not provisioned (performs zero network calls and never invents endpoints).
 */
export class UpdaterService {
  private readonly updater: SecureUpdater | null;
  private readonly unconfiguredReason?: string;
  private readonly fallbackState: UpdaterState;

  constructor(options: UpdaterServiceOptions) {
    const channel: UpdateChannel = options.channel ?? 'stable';
    const hasFeed = typeof options.feedUrl === 'string' && options.feedUrl.trim().length > 0;
    const hasKeys =
      Boolean(options.trustedPublicKeys) &&
      Object.keys(options.trustedPublicKeys ?? {}).length > 0;
    const hasOrigins = Array.isArray(options.allowedOrigins) && options.allowedOrigins.length > 0;

    this.fallbackState = {
      status: 'idle',
      currentVersion: options.currentVersion,
      channel,
      downloadBytesReceived: 0,
      downloadBytesTotal: 0
    };

    if (!hasFeed || !hasKeys || !hasOrigins) {
      this.updater = null;
      this.unconfiguredReason =
        'Automatic updates are not configured (production HTTPS feed URL and pinned Ed25519 release public keys are not provisioned).';
      return;
    }

    this.updater = new SecureUpdater({
      currentVersion: options.currentVersion,
      channel,
      feedUrl: options.feedUrl!,
      trustedPublicKeys: options.trustedPublicKeys!,
      revokedKeyIds: options.revokedKeyIds,
      allowedOrigins: options.allowedOrigins!,
      storageDir: path.join(options.userDataDir, 'updater')
    });
  }

  isConfigured(): boolean {
    return this.updater !== null;
  }

  getStatus(): UpdaterServiceStatus {
    return {
      configured: this.updater !== null,
      ...(this.unconfiguredReason ? { reason: this.unconfiguredReason } : {}),
      state: this.updater ? this.updater.getState() : { ...this.fallbackState }
    };
  }

  async checkForUpdates(): Promise<{
    configured: boolean;
    available: SignedUpdateManifest | null;
    status: UpdaterServiceStatus;
  }> {
    if (!this.updater) {
      return {
        configured: false,
        available: null,
        status: this.getStatus()
      };
    }
    const available = await this.updater.checkForUpdates();
    return {
      configured: true,
      available,
      status: this.getStatus()
    };
  }

  cancel(): UpdaterServiceStatus {
    if (this.updater) {
      this.updater.cancel();
    }
    return this.getStatus();
  }
}

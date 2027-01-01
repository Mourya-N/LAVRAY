import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../src/shared/ipc-channels';
import { validateIpcSender } from '../../src/main/security/ipc-validator';
import { UpdaterService } from '../../src/main/updater/updater-service';
import {
  SecureUpdater,
  signUpdateManifest,
  type SignedUpdateManifest,
} from '../../src/main/updater/secure-updater';

describe('Updater Electron IPC Boundary & Lifecycle Qualification', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-updater-ipc-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function createHarness(updaterService: UpdaterService) {
    const trustedWindow = {
      id: 1,
      webContents: { id: 101 },
    };
    const handlers = new Map<string, (event: any, payload?: unknown) => Promise<unknown> | unknown>();
    const allowOrigins = ['file://'];

    const register = (channel: string, fn: () => unknown | Promise<unknown>) => {
      handlers.set(channel, async (event) => {
        const senderWin = event.sender.id === trustedWindow.webContents.id ? trustedWindow : undefined;
        const check = validateIpcSender(event, {
          trustedWebContentsId: () => senderWin?.webContents.id ?? null,
          allowOrigins,
        });
        if (!check.valid || !senderWin) {
          throw new Error(check.reason || 'Unauthorized IPC caller');
        }
        return fn();
      });
    };

    register(IPC_CHANNELS.UPDATER_STATUS, () => updaterService.getStatus());
    register(IPC_CHANNELS.UPDATER_CHECK, () => updaterService.checkForUpdates());
    register(IPC_CHANNELS.UPDATER_CANCEL, () => updaterService.cancel());

    return {
      invoke: async (channel: string, event: any, payload?: unknown) => {
        const h = handlers.get(channel);
        if (!h) throw new Error(`Missing handler for ${channel}`);
        return h(event, payload);
      },
      trustedEvent: {
        sender: { id: 101, getURL: () => 'file:///app/dist/renderer/index.html' },
        senderFrame: { url: 'file:///app/dist/renderer/index.html' },
      },
      untrustedOriginEvent: {
        sender: { id: 101, getURL: () => 'https://evil.example.com/' },
        senderFrame: { url: 'https://evil.example.com/' },
      },
      unexpectedSenderEvent: {
        sender: { id: 999, getURL: () => 'file:///app/dist/renderer/index.html' },
        senderFrame: { url: 'file:///app/dist/renderer/index.html' },
      },
    };
  }

  it('1. trusted main frame retrieves unconfigured fail-closed updater status', async () => {
    const svc = new UpdaterService({ userDataDir: tmpDir, currentVersion: '1.0.0' });
    const h = createHarness(svc);
    const status = (await h.invoke(IPC_CHANNELS.UPDATER_STATUS, h.trustedEvent)) as any;
    expect(status.configured).toBe(false);
    expect(status.state.status).toBe('idle');
    expect(status.state.currentVersion).toBe('1.0.0');
  });

  it('2. trusted frame check performs zero network calls when production config is absent', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const svc = new UpdaterService({ userDataDir: tmpDir, currentVersion: '1.0.0' });
    const h = createHarness(svc);
    const result = (await h.invoke(IPC_CHANNELS.UPDATER_CHECK, h.trustedEvent)) as any;
    expect(result.configured).toBe(false);
    expect(result.available).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('3. rejects untrusted senderFrame origin on all three updater IPC channels', async () => {
    const svc = new UpdaterService({ userDataDir: tmpDir, currentVersion: '1.0.0' });
    const h = createHarness(svc);
    for (const ch of [IPC_CHANNELS.UPDATER_STATUS, IPC_CHANNELS.UPDATER_CHECK, IPC_CHANNELS.UPDATER_CANCEL]) {
      await expect(h.invoke(ch, h.untrustedOriginEvent)).rejects.toThrow(/Disallowed sender origin/);
    }
  });

  it('4. rejects unexpected webContents sender ID on all three updater IPC channels', async () => {
    const svc = new UpdaterService({ userDataDir: tmpDir, currentVersion: '1.0.0' });
    const h = createHarness(svc);
    for (const ch of [IPC_CHANNELS.UPDATER_STATUS, IPC_CHANNELS.UPDATER_CHECK, IPC_CHANNELS.UPDATER_CANCEL]) {
      await expect(h.invoke(ch, h.unexpectedSenderEvent)).rejects.toThrow(/Unauthorized IPC sender/);
    }
  });

  it('5. renderer-supplied URL/key/manifest parameters are completely ignored', async () => {
    const svc = new UpdaterService({ userDataDir: tmpDir, currentVersion: '1.0.0' });
    const h = createHarness(svc);
    const res = (await h.invoke(IPC_CHANNELS.UPDATER_CHECK, h.trustedEvent, {
      feedUrl: 'https://evil.example.com/manifest.json',
      trustedPublicKeys: { evil: '-----BEGIN PUBLIC KEY-----...' },
      storageDir: '/tmp/evil',
    })) as any;
    expect(res.configured).toBe(false);
    expect(res.available).toBeNull();
    expect(svc.isConfigured()).toBe(false);
  });

  it('6. cancel() on idle updater does not clobber idle state (safe on shutdown)', async () => {
    const svc = new UpdaterService({ userDataDir: tmpDir, currentVersion: '1.0.0' });
    const h = createHarness(svc);
    const res = (await h.invoke(IPC_CHANNELS.UPDATER_CANCEL, h.trustedEvent)) as any;
    expect(res.state.status).toBe('idle');
  });

  it('7. verifyManifestEnvelope strips unauthenticated extra JSON keys after signature check', () => {
    const kp = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const updater = new SecureUpdater({
      currentVersion: '1.0.0',
      channel: 'stable',
      platform: 'darwin',
      arch: 'arm64',
      feedUrl: 'https://updates.example.com/manifest.json',
      trustedPublicKeys: { k1: kp.publicKey },
      allowedOrigins: ['https://updates.example.com'],
      storageDir: tmpDir,
    });
    const manifest: SignedUpdateManifest = {
      version: '1.2.0',
      channel: 'stable',
      platform: 'darwin',
      arch: 'arm64',
      url: 'https://updates.example.com/app.zip',
      sha512: 'a'.repeat(128),
      size: 1024,
      releaseDate: '2027-01-01T00:00:00Z',
      keyId: 'k1',
    };
    const env = signUpdateManifest(manifest, kp.privateKey);
    const injected = { manifest: { ...env.manifest, evilInjectedField: 'pwned' }, signature: env.signature };
    const verified = updater.verifyManifestEnvelope(injected) as unknown as Record<string, unknown>;
    expect(verified.version).toBe('1.2.0');
    expect('evilInjectedField' in verified).toBe(false);
  });

  it('8. UpdaterService.cancel() safely handles configured updater with no active operation', () => {
    const kp = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const svc = new UpdaterService({
      userDataDir: tmpDir,
      currentVersion: '1.0.0',
      feedUrl: 'https://updates.example.com/manifest.json',
      trustedPublicKeys: { k1: kp.publicKey },
      allowedOrigins: ['https://updates.example.com'],
    });
    expect(svc.isConfigured()).toBe(true);
    const after = svc.cancel();
    expect(after.state.status).toBe('idle');
  });
});

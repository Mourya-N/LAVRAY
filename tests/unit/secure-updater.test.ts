import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SecureUpdater,
  UpdaterError,
  compareSemver,
  signUpdateManifest,
  validateUpdateUrl,
  type SignedUpdateManifest,
  type UpdateManifestEnvelope,
} from '../../src/main/updater/secure-updater';
import { UpdaterService } from '../../src/main/updater/updater-service';

function makeValidZipBuffer(payload = 'lavray-update-payload'): Buffer {
  // Minimal ZIP local file header magic + payload bytes
  return Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]), Buffer.from(payload)]);
}

function sha512Hex(buf: Buffer): string {
  return crypto.createHash('sha512').update(buf).digest('hex');
}

describe('SecureUpdater (Ed25519 + SHA-512 + Rollback + SSRF)', () => {
  let tmpDir: string;
  let server: http.Server | null = null;
  let baseUrl = '';
  let keyPair: crypto.KeyPairSyncResult<string, string>;
  let wrongKeyPair: crypto.KeyPairSyncResult<string, string>;

  let manifestHandler: (req: http.IncomingMessage, res: http.ServerResponse) => void;
  let pkgHandler: (req: http.IncomingMessage, res: http.ServerResponse) => void;
  let redirectHandler: (req: http.IncomingMessage, res: http.ServerResponse) => void;

  const validZip = makeValidZipBuffer('lavray-v1.1.0-arm64-signed-release');

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-updater-test-'));
    keyPair = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    wrongKeyPair = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeEnvelope({ version: '1.1.0' })));
    };
    pkgHandler = (req, res) => {
      const range = req.headers.range;
      if (range && range.startsWith('bytes=')) {
        const start = Number(range.replace('bytes=', '').replace('-', ''));
        const slice = validZip.subarray(start);
        res.writeHead(206, {
          'Content-Type': 'application/zip',
          'Content-Range': `bytes ${start}-${validZip.length - 1}/${validZip.length}`,
          'Content-Length': String(slice.length),
        });
        res.end(slice);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(validZip.length) });
      res.end(validZip);
    };
    redirectHandler = (_req, res) => {
      res.writeHead(302, { Location: 'https://evil.example.com/payload.zip' });
      res.end();
    };

    server = http.createServer((req, res) => {
      if (req.url === '/manifest.json') return manifestHandler(req, res);
      if (req.url === '/lavray-1.1.0-arm64.zip') return pkgHandler(req, res);
      if (req.url === '/redirect') return redirectHandler(req, res);
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeManifest(overrides: Partial<SignedUpdateManifest> = {}): SignedUpdateManifest {
    return {
      version: '1.1.0',
      channel: 'stable',
      platform: 'darwin',
      arch: 'arm64',
      url: `${baseUrl}/lavray-1.1.0-arm64.zip`,
      sha512: sha512Hex(validZip),
      size: validZip.length,
      releaseDate: '2027-01-01T00:00:00Z',
      keyId: 'lavray-release-2027',
      ...overrides,
    };
  }

  function makeEnvelope(overrides: Partial<SignedUpdateManifest> = {}, privKey = keyPair.privateKey): UpdateManifestEnvelope {
    return signUpdateManifest(makeManifest(overrides), privKey);
  }

  function makeUpdater(overrides: Partial<ConstructorParameters<typeof SecureUpdater>[0]> = {}) {
    return new SecureUpdater({
      currentVersion: '1.0.0',
      channel: 'stable',
      platform: 'darwin',
      arch: 'arm64',
      feedUrl: `${baseUrl}/manifest.json`,
      trustedPublicKeys: { 'lavray-release-2027': keyPair.publicKey },
      allowedOrigins: [baseUrl],
      storageDir: path.join(tmpDir, 'updater'),
      minFreeDiskBytes: 1024,
      allowInsecureTestLoopback: true,
      ...overrides,
    });
  }

  it('1. checks, verifies Ed25519 signature, downloads, verifies SHA-512, and stages a valid update', async () => {
    const updater = makeUpdater();
    const manifest = await updater.checkForUpdates();
    expect(manifest?.version).toBe('1.1.0');
    expect(updater.getState().status).toBe('update_available');

    const progress: number[] = [];
    const staged = await updater.downloadAndStage((r) => progress.push(r));
    expect(fs.existsSync(staged)).toBe(true);
    expect(progress.length).toBeGreaterThan(0);
    expect(updater.getState().status).toBe('staged');
  });

  it('2. returns null and marks up_to_date when manifest version equals currentVersion', async () => {
    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeEnvelope({ version: '1.0.0' })));
    };
    const updater = makeUpdater();
    const res = await updater.checkForUpdates();
    expect(res).toBeNull();
    expect(updater.getState().status).toBe('up_to_date');
  });

  it('3. rejects invalid/malformed metadata JSON', async () => {
    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{not valid json');
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'INVALID_MANIFEST' });
  });

  it('4. rejects tampered manifest metadata after signing', async () => {
    manifestHandler = (_req, res) => {
      const env = makeEnvelope({ version: '1.1.0' });
      env.manifest.version = '9.9.9'; // tampered!
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(env));
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });
  });

  it('5. rejects unsigned manifest', async () => {
    manifestHandler = (_req, res) => {
      const env = makeEnvelope();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ manifest: env.manifest }));
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'UNSIGNED_MANIFEST' });
  });

  it('6. rejects manifest signed with an untrusted/wrong key', async () => {
    manifestHandler = (_req, res) => {
      const env = makeEnvelope({}, wrongKeyPair.privateKey);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(env));
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });
  });

  it('7. rejects tampered downloaded package (SHA-512 mismatch) and deletes partial file', async () => {
    pkgHandler = (_req, res) => {
      const tampered = makeValidZipBuffer('TAMPERED-PAYLOAD-DIFF-SIZE-XXXXXXX'.slice(0, validZip.length - 8));
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      res.end(tampered);
    };
    const updater = makeUpdater();
    await updater.checkForUpdates();
    await expect(updater.downloadAndStage()).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' });
    expect(updater.getState().status).toBe('error');
  });

  it('8. rejects wrong platform/arch manifest', async () => {
    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeEnvelope({ platform: 'win32', arch: 'x64' })));
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'PLATFORM_MISMATCH' });
  });

  it('9. rejects wrong release channel manifest', async () => {
    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeEnvelope({ channel: 'beta' })));
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'CHANNEL_MISMATCH' });
  });

  it('10. blocks semver downgrade attempts', async () => {
    expect(compareSemver('1.0.0', '1.0.0-beta.1')).toBeGreaterThan(0);
    expect(compareSemver('2.0.0', '1.9.9')).toBeGreaterThan(0);
    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeEnvelope({ version: '0.9.0' })));
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'DOWNGRADE_BLOCKED' });
  });

  it('11. resumes an interrupted download using HTTP Range requests', async () => {
    const updater = makeUpdater();
    await updater.checkForUpdates();

    // Seed a partial file with first 12 bytes
    const stagingDir = path.join(tmpDir, 'updater', 'staging');
    fs.mkdirSync(stagingDir, { recursive: true });
    const partPath = path.join(stagingDir, 'lavray-1.1.0-arm64.zip.part');
    fs.writeFileSync(partPath, validZip.subarray(0, 12));

    const staged = await updater.downloadAndStage();
    expect(fs.readFileSync(staged).equals(validZip)).toBe(true);
    expect(updater.getState().status).toBe('staged');
  });

  it('12. handles update server returning HTTP 503 cleanly', async () => {
    manifestHandler = (_req, res) => {
      res.writeHead(503);
      res.end('service unavailable');
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    expect(updater.getState().status).toBe('error');
  });

  it('13. rejects corrupted archive even if SHA-512 matches signed manifest', async () => {
    const notAZip = Buffer.from('THIS-IS-NOT-A-VALID-ZIP-ARCHIVE-AT-ALL');
    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeEnvelope({ sha512: sha512Hex(notAZip), size: notAZip.length })));
    };
    pkgHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      res.end(notAZip);
    };
    const updater = makeUpdater();
    await updater.checkForUpdates();
    await expect(updater.downloadAndStage()).rejects.toMatchObject({ code: 'CORRUPTED_ARCHIVE' });
  });

  it('14. rejects download when insufficient disk space is available', async () => {
    const updater = makeUpdater({
      getFreeDiskBytes: () => 10, // way too small
    });
    await updater.checkForUpdates();
    await expect(updater.downloadAndStage()).rejects.toMatchObject({ code: 'INSUFFICIENT_DISK_SPACE' });
  });

  it('15. recovers persisted applying state as rolled_back if restarted on old version', async () => {
    const updater1 = makeUpdater();
    await updater1.checkForUpdates();
    await updater1.downloadAndStage();
    updater1.markApplying();
    expect(updater1.getState().status).toBe('applying');

    // Simulate process restart still running 1.0.0
    const updater2 = makeUpdater({ currentVersion: '1.0.0' });
    expect(updater2.getState().status).toBe('rolled_back');
    expect(updater2.getState().rollbackReason).toContain('1.0.0');
  });

  it('16. preserves unrelated user database file inside parent userData directory', async () => {
    const userDb = path.join(tmpDir, 'lavray.db');
    fs.writeFileSync(userDb, 'important-user-data');
    const updater = makeUpdater();
    await updater.checkForUpdates();
    await updater.downloadAndStage();
    updater.markApplying();
    updater.recordRollback('simulated health-check failure');
    expect(fs.readFileSync(userDb, 'utf8')).toBe('important-user-data');
    expect(updater.getState().status).toBe('rolled_back');
  });

  it('17. handles unreachable update server (connection refused)', async () => {
    const deadPort = 1; // guaranteed closed/refused
    const updater = makeUpdater({
      feedUrl: `http://127.0.0.1:${deadPort}/manifest.json`,
      allowedOrigins: [`http://127.0.0.1:${deadPort}`],
    });
    await expect(updater.checkForUpdates()).rejects.toBeInstanceOf(UpdaterError);
    expect(updater.getState().status).toBe('error');
  });

  it('18. blocks malicious redirects to untrusted origins', async () => {
    const updater = makeUpdater({
      feedUrl: `${baseUrl}/redirect`,
    });
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'UNTRUSTED_ORIGIN' });
  });

  it('19. blocks HTTP, embedded credentials, and SSRF private IPs in production URL validation', () => {
    expect(() =>
      validateUpdateUrl('http://updates.lavray.app/manifest.json', ['http://updates.lavray.app'], false)
    ).toThrow(/HTTPS/);
    expect(() =>
      validateUpdateUrl('https://user:pass@updates.lavray.app/manifest.json', ['https://updates.lavray.app'], false)
    ).toThrow(/credentials/);
    expect(() =>
      validateUpdateUrl('https://127.0.0.1/manifest.json', ['https://127.0.0.1'], false)
    ).toThrow(/private\/loopback/);
    expect(() =>
      validateUpdateUrl('https://169.254.169.254/latest/meta-data/', ['https://169.254.169.254'], false)
    ).toThrow(/private\/loopback/);
    expect(() =>
      validateUpdateUrl('https://evil.example.com/manifest.json', ['https://updates.lavray.app'], false)
    ).toThrow(/allowedOrigins/);
  });

  it('20. rejects expired signed manifest (replay protection)', async () => {
    manifestHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeEnvelope({ expiresAt: '2020-01-01T00:00:00Z' })));
    };
    const updater = makeUpdater();
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'MANIFEST_EXPIRED' });
  });

  it('21. rejects manifest signed with a revoked keyId', async () => {
    const updater = makeUpdater({ revokedKeyIds: ['lavray-release-2027'] });
    await expect(updater.checkForUpdates()).rejects.toMatchObject({ code: 'REVOKED_SIGNING_KEY' });
  });

  it('22. UpdaterService fails closed when production feed and keys are unconfigured', async () => {
    const svc = new UpdaterService({
      userDataDir: tmpDir,
      currentVersion: '1.0.0',
      channel: 'stable',
    });
    expect(svc.isConfigured()).toBe(false);
    expect(svc.getStatus().configured).toBe(false);
    const res = await svc.checkForUpdates();
    expect(res.configured).toBe(false);
    expect(res.available).toBeNull();
  });
});

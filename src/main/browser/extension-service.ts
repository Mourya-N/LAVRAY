import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { session, type Extension } from 'electron';
import type { BrowserExtensionInfo, ExtensionInstallPreview } from '@shared/types';
import type { BrowserRepository } from '@main/db/repositories/browser-repo';
import type { AuditLogger } from '@main/security/audit-logger';

const execFileAsync = promisify(execFile);

const MAX_PACKAGE_BYTES = 50 * 1024 * 1024; // 50 MB

interface ParsedManifest {
  name: string;
  version: string;
  description: string;
  author: string;
  manifestVersion: number;
  permissions: string[];
  hostPermissions: string[];
  homepageUrl: string | null;
  actionPopup: string | null;
  actionTitle: string | null;
  iconRelPath: string | null;
  warnings: string[];
  unsupportedApis: string[];
}

interface StagedExtension {
  stageId: string;
  sourceDir: string;
  cleanupDir: string | null;
  installSource: 'unpacked' | 'package';
  manifest: ParsedManifest;
}

const KNOWN_UNSUPPORTED_APIS = new Set([
  'identity',
  'bookmarks',
  'history',
  'topSites',
  'sessions',
  'tabGroups',
  'sidePanel',
  'offscreen',
  'gcm',
  'tts'
]);

const HIGH_RISK_PERMISSIONS = new Set([
  '<all_urls>',
  'webRequest',
  'webRequestBlocking',
  'declarativeNetRequest',
  'cookies',
  'debugger',
  'nativeMessaging',
  'management',
  'privacy',
  'proxy'
]);

export class BrowserExtensionService {
  private readonly extensionsRoot: string;
  private readonly stagingRoot: string;
  private readonly staged = new Map<string, StagedExtension>();
  private readonly runtimeIdByDbId = new Map<string, string>();

  constructor(
    userDataDir: string,
    private readonly browserRepo: BrowserRepository,
    private readonly auditLogger: AuditLogger
  ) {
    this.extensionsRoot = path.join(userDataDir, 'extensions');
    this.stagingRoot = path.join(userDataDir, 'extensions-staging');
    fs.mkdirSync(this.extensionsRoot, { recursive: true });
    fs.mkdirSync(this.stagingRoot, { recursive: true });
  }

  public async loadEnabledOnStartup(): Promise<void> {
    const records = this.browserRepo.listExtensions();
    for (const ext of records) {
      if (!ext.enabled) continue;
      if (!fs.existsSync(ext.installPath)) {
        this.browserRepo.setExtensionEnabled(ext.id, false, 'Extension directory missing on disk');
        continue;
      }
      try {
        const loaded = await this.loadIntoSession(ext.installPath);
        this.runtimeIdByDbId.set(ext.id, loaded.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load extension';
        this.browserRepo.setExtensionEnabled(ext.id, false, msg);
      }
    }
  }

  public listExtensions(): BrowserExtensionInfo[] {
    const loadedByPath = new Map<string, Extension>();
    try {
      const extApi = session.defaultSession.extensions;
      const loaded = extApi?.getAllExtensions
        ? extApi.getAllExtensions()
        : session.defaultSession.getAllExtensions?.() ?? [];
      for (const e of loaded) {
        loadedByPath.set(path.resolve(e.path), e);
      }
    } catch {
      // ignore if session not ready in unit test
    }

    return this.browserRepo.listExtensions().map((ext) => {
      const runtime = loadedByPath.get(path.resolve(ext.installPath));
      if (runtime) this.runtimeIdByDbId.set(ext.id, runtime.id);
      return {
        ...ext,
        runtimeId: runtime?.id ?? this.runtimeIdByDbId.get(ext.id) ?? null,
        loaded: Boolean(runtime),
        unsupportedApis: ext.permissions.filter((p) => KNOWN_UNSUPPORTED_APIS.has(p))
      };
    });
  }

  public async stageUnpackedDirectory(dirPath: string): Promise<ExtensionInstallPreview> {
    const resolved = path.resolve(dirPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error('Selected path is not a valid directory');
    }
    this.assertNoSymlinks(resolved);
    const manifest = this.parseAndValidateManifest(resolved);
    const stageId = `ext-stage-${randomUUID()}`;
    this.staged.set(stageId, {
      stageId,
      sourceDir: resolved,
      cleanupDir: null,
      installSource: 'unpacked',
      manifest
    });
    return this.toPreview(stageId, 'unpacked', manifest);
  }

  public async stagePackageFile(filePath: string): Promise<ExtensionInstallPreview> {
    const resolved = path.resolve(filePath);
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new Error('Selected file does not exist');
    if (stat.size <= 0 || stat.size > MAX_PACKAGE_BYTES) {
      throw new Error('Extension package must be between 1 byte and 50 MB');
    }

    const stageId = `ext-stage-${randomUUID()}`;
    const extractDir = path.join(this.stagingRoot, stageId);
    fs.mkdirSync(extractDir, { recursive: true });

    let tempZipToDelete: string | null = null;
    try {
      const raw = fs.readFileSync(resolved);
      let zipPath = resolved;

      // Handle CRX2 / CRX3 format ("Cr24" header)
      if (raw.subarray(0, 4).toString('ascii') === 'Cr24') {
        const version = raw.readUInt32LE(4);
        let zipOffset = 0;
        if (version === 2) {
          const pubKeyLen = raw.readUInt32LE(8);
          const sigLen = raw.readUInt32LE(12);
          zipOffset = 16 + pubKeyLen + sigLen;
        } else if (version === 3) {
          const headerLen = raw.readUInt32LE(8);
          zipOffset = 12 + headerLen;
        } else {
          throw new Error(`Unsupported CRX version: ${version}`);
        }
        if (zipOffset <= 0 || zipOffset >= raw.length) {
          throw new Error('Malformed CRX package header');
        }
        tempZipToDelete = path.join(this.stagingRoot, `${stageId}.zip`);
        fs.writeFileSync(tempZipToDelete, raw.subarray(zipOffset));
        zipPath = tempZipToDelete;
      } else if (!(raw[0] === 0x50 && raw[1] === 0x4b)) {
        throw new Error('Unsupported extension package format (expected .zip or .crx)');
      }

      await this.validateZipArchiveBeforeExtract(zipPath, extractDir);

      if (process.platform === 'win32') {
        await execFileAsync('powershell', [
          '-NoProfile',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
        ]);
      } else {
        await execFileAsync('unzip', ['-q', '-o', zipPath, '-d', extractDir]);
      }

      this.assertNoSymlinks(extractDir);
      const manifestRoot = this.findManifestRoot(extractDir);
      const manifest = this.parseAndValidateManifest(manifestRoot);

      this.staged.set(stageId, {
        stageId,
        sourceDir: manifestRoot,
        cleanupDir: extractDir,
        installSource: 'package',
        manifest
      });
      return this.toPreview(stageId, 'package', manifest);
    } catch (err) {
      fs.rmSync(extractDir, { recursive: true, force: true });
      throw err;
    } finally {
      if (tempZipToDelete) {
        fs.rmSync(tempZipToDelete, { force: true });
      }
    }
  }

  public discardStage(stageId: string): void {
    const staged = this.staged.get(stageId);
    if (!staged) return;
    if (staged.cleanupDir) {
      fs.rmSync(staged.cleanupDir, { recursive: true, force: true });
    }
    this.staged.delete(stageId);
  }

  public async confirmInstall(stageId: string): Promise<BrowserExtensionInfo> {
    const staged = this.staged.get(stageId);
    if (!staged) throw new Error('Extension staging session expired or not found');

    const dbId = `ext-${randomUUID()}`;
    const targetDir = path.join(this.extensionsRoot, dbId);
    try {
      this.copyDirectorySafe(staged.sourceDir, targetDir);
      const loaded = await this.loadIntoSession(targetDir);
      this.runtimeIdByDbId.set(dbId, loaded.id);

      const iconDataUrl = this.readIconAsDataUrl(targetDir, staged.manifest.iconRelPath);
      const now = Date.now();
      this.browserRepo.upsertExtension({
        id: dbId,
        name: staged.manifest.name,
        version: staged.manifest.version,
        description: staged.manifest.description,
        author: staged.manifest.author,
        installSource: staged.installSource,
        installPath: targetDir,
        enabled: true,
        permissions: staged.manifest.permissions,
        hostPermissions: staged.manifest.hostPermissions,
        manifestVersion: staged.manifest.manifestVersion,
        homepageUrl: staged.manifest.homepageUrl,
        actionPopup: staged.manifest.actionPopup,
        actionTitle: staged.manifest.actionTitle,
        actionIconDataUrl: iconDataUrl,
        errorMessage: null,
        installedAt: now,
        updatedAt: now
      });

      this.auditLogger.log({
        category: 'security',
        action: 'browser_extension_installed',
        actor: 'user',
        details: {
          id: dbId,
          name: staged.manifest.name,
          version: staged.manifest.version,
          permissions: staged.manifest.permissions
        }
      });

      return this.listExtensions().find((e) => e.id === dbId)!;
    } catch (err) {
      fs.rmSync(targetDir, { recursive: true, force: true });
      throw err;
    } finally {
      this.discardStage(stageId);
    }
  }

  public async setEnabled(extensionId: string, enabled: boolean): Promise<BrowserExtensionInfo[]> {
    const ext = this.browserRepo.listExtensions().find((e) => e.id === extensionId);
    if (!ext) throw new Error('Extension not found');

    if (enabled) {
      if (!fs.existsSync(ext.installPath)) {
        this.browserRepo.setExtensionEnabled(extensionId, false, 'Extension directory missing');
        throw new Error('Extension directory is missing on disk');
      }
      const loaded = await this.loadIntoSession(ext.installPath);
      this.runtimeIdByDbId.set(extensionId, loaded.id);
      this.browserRepo.setExtensionEnabled(extensionId, true, null);
    } else {
      const runtimeId = this.runtimeIdByDbId.get(extensionId);
      if (runtimeId) {
        await this.unloadFromSession(runtimeId);
        this.runtimeIdByDbId.delete(extensionId);
      }
      this.browserRepo.setExtensionEnabled(extensionId, false, null);
    }
    return this.listExtensions();
  }

  public async reloadExtension(extensionId: string): Promise<BrowserExtensionInfo[]> {
    const ext = this.browserRepo.listExtensions().find((e) => e.id === extensionId);
    if (!ext) throw new Error('Extension not found');
    const runtimeId = this.runtimeIdByDbId.get(extensionId);
    if (runtimeId) {
      await this.unloadFromSession(runtimeId);
      this.runtimeIdByDbId.delete(extensionId);
    }
    if (ext.enabled) {
      const loaded = await this.loadIntoSession(ext.installPath);
      this.runtimeIdByDbId.set(extensionId, loaded.id);
      this.browserRepo.setExtensionEnabled(extensionId, true, null);
    }
    return this.listExtensions();
  }

  public async removeExtension(extensionId: string): Promise<BrowserExtensionInfo[]> {
    const ext = this.browserRepo.listExtensions().find((e) => e.id === extensionId);
    if (!ext) return this.listExtensions();

    const runtimeId = this.runtimeIdByDbId.get(extensionId);
    if (runtimeId) {
      await this.unloadFromSession(runtimeId);
      this.runtimeIdByDbId.delete(extensionId);
    }

    if (path.resolve(ext.installPath).startsWith(path.resolve(this.extensionsRoot))) {
      fs.rmSync(ext.installPath, { recursive: true, force: true });
    }
    this.browserRepo.deleteExtension(extensionId);
    this.auditLogger.log({
      category: 'security',
      action: 'browser_extension_removed',
      actor: 'user',
      details: { id: extensionId, name: ext.name }
    });
    return this.listExtensions();
  }

  public getActionPopupUrl(extensionId: string): string | null {
    const ext = this.listExtensions().find((e) => e.id === extensionId);
    if (!ext || !ext.loaded || !ext.runtimeId || !ext.actionPopup) return null;
    const cleanRel = ext.actionPopup.replace(/^\/+/, '');
    return `chrome-extension://${ext.runtimeId}/${cleanRel}`;
  }

  private async loadIntoSession(installPath: string): Promise<Extension> {
    const extApi = session.defaultSession.extensions;
    if (extApi?.loadExtension) {
      return extApi.loadExtension(installPath, { allowFileAccess: false });
    }
    if (session.defaultSession.loadExtension) {
      return session.defaultSession.loadExtension(installPath, { allowFileAccess: false });
    }
    throw new Error('Electron session extension API is unavailable in this environment');
  }

  private async unloadFromSession(runtimeId: string): Promise<void> {
    try {
      const extApi = session.defaultSession.extensions;
      if (extApi?.removeExtension) {
        extApi.removeExtension(runtimeId);
      } else if (session.defaultSession.removeExtension) {
        session.defaultSession.removeExtension(runtimeId);
      }
    } catch {
      // ignore if already unloaded
    }
  }

  private findManifestRoot(dir: string): string {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
    if (entries.length === 1) {
      const nested = path.join(dir, entries[0].name);
      if (fs.existsSync(path.join(nested, 'manifest.json'))) return nested;
    }
    throw new Error('manifest.json not found in extension package');
  }

  private parseAndValidateManifest(rootDir: string): ParsedManifest {
    const manifestPath = path.join(rootDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error('Directory does not contain manifest.json');
    }
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<string, unknown>;
    const manifestVersion = Number(raw.manifest_version);
    if (manifestVersion !== 2 && manifestVersion !== 3) {
      throw new Error(`Unsupported manifest_version: ${String(raw.manifest_version)} (expected 2 or 3)`);
    }
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const version = typeof raw.version === 'string' ? raw.version.trim() : '';
    if (!name || !version) {
      throw new Error('manifest.json must declare non-empty name and version');
    }

    const permissions = Array.isArray(raw.permissions)
      ? raw.permissions.filter((p): p is string => typeof p === 'string')
      : [];
    const hostPermissions = Array.isArray(raw.host_permissions)
      ? raw.host_permissions.filter((p): p is string => typeof p === 'string')
      : [];

    const action = (raw.action ?? raw.browser_action ?? raw.page_action) as Record<string, unknown> | undefined;
    const actionPopup = typeof action?.default_popup === 'string' ? action.default_popup : null;
    const actionTitle = typeof action?.default_title === 'string' ? action.default_title : name;

    let iconRelPath: string | null = null;
    const iconsObj = (raw.icons ?? action?.default_icon) as Record<string, unknown> | string | undefined;
    if (typeof iconsObj === 'string') {
      iconRelPath = iconsObj;
    } else if (iconsObj && typeof iconsObj === 'object') {
      iconRelPath =
        (typeof iconsObj['48'] === 'string' && iconsObj['48']) ||
        (typeof iconsObj['32'] === 'string' && iconsObj['32']) ||
        (typeof iconsObj['128'] === 'string' && iconsObj['128']) ||
        (typeof iconsObj['16'] === 'string' && iconsObj['16']) ||
        null;
    }

    const warnings: string[] = [];
    if (manifestVersion === 2) {
      warnings.push('Manifest V2 extension: some background page APIs may have limited support in Chromium.');
    }
    const risky = [...permissions, ...hostPermissions].filter(
      (p) => HIGH_RISK_PERMISSIONS.has(p) || p.includes('://*/*')
    );
    if (risky.length > 0) {
      warnings.push(`Requests elevated permissions: ${risky.join(', ')}`);
    }
    const unsupportedApis = permissions.filter((p) => KNOWN_UNSUPPORTED_APIS.has(p));
    if (unsupportedApis.length > 0) {
      warnings.push(`Unsupported Chrome/Firefox APIs in Electron: ${unsupportedApis.join(', ')}`);
    }

    return {
      name,
      version,
      description: typeof raw.description === 'string' ? raw.description : '',
      author: typeof raw.author === 'string' ? raw.author : 'Third-Party Developer',
      manifestVersion,
      permissions,
      hostPermissions,
      homepageUrl: typeof raw.homepage_url === 'string' ? raw.homepage_url : null,
      actionPopup,
      actionTitle,
      iconRelPath,
      warnings,
      unsupportedApis
    };
  }

  private toPreview(
    stageId: string,
    installSource: 'unpacked' | 'package',
    m: ParsedManifest
  ): ExtensionInstallPreview {
    return {
      stageId,
      name: m.name,
      version: m.version,
      description: m.description,
      author: m.author,
      manifestVersion: m.manifestVersion,
      permissions: m.permissions,
      hostPermissions: m.hostPermissions,
      installSource,
      warnings: m.warnings,
      unsupportedApis: m.unsupportedApis
    };
  }

  private async validateZipArchiveBeforeExtract(zipPath: string, targetDir: string): Promise<void> {
    if (process.platform === 'win32') return;
    const [{ stdout: namesOut }, { stdout: metaOut }] = await Promise.all([
      execFileAsync('unzip', ['-Z', '-1', zipPath]),
      execFileAsync('unzip', ['-Z', zipPath])
    ]);
    const resolvedTarget = path.resolve(targetDir);

    const entries = namesOut.split(/\r?\n/).filter(Boolean);
    if (entries.length > 5000) {
      throw new Error('Extension archive exceeds maximum allowed file count (5000)');
    }
    for (const entryName of entries) {
      if (
        entryName.startsWith('/') ||
        entryName.startsWith('\\') ||
        /^[A-Za-z]:/.test(entryName) ||
        entryName.split(/[\\/]/).includes('..')
      ) {
        throw new Error(`Blocked path traversal entry in extension archive: ${entryName}`);
      }
      const dest = path.resolve(resolvedTarget, entryName);
      if (!dest.startsWith(resolvedTarget + path.sep) && dest !== resolvedTarget) {
        throw new Error(`Blocked zip-slip entry in extension archive: ${entryName}`);
      }
    }

    let totalBytes = 0;
    for (const line of metaOut.split(/\r?\n/)) {
      const m = /^([?ldrwxstST-]{10})\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s+(.+)$/.exec(line);
      if (!m) continue;
      const mode = m[1];
      const size = Number(m[2]);
      const entryName = m[3];
      totalBytes += Number.isFinite(size) ? size : 0;
      if (totalBytes > 200 * 1024 * 1024) {
        throw new Error('Extension archive exceeds maximum uncompressed size (200 MB)');
      }
      if (mode.startsWith('l') || mode.startsWith('b') || mode.startsWith('c') || mode.startsWith('p') || mode.startsWith('s')) {
        throw new Error(`Disallowed special file or symlink in extension archive: ${entryName}`);
      }
    }
  }

  private assertNoSymlinks(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const lstat = fs.lstatSync(full);
      if (lstat.isSymbolicLink()) {
        throw new Error(`Symbolic links are not allowed in extension packages (${entry.name})`);
      }
      if (lstat.isDirectory()) {
        this.assertNoSymlinks(full);
      }
    }
  }

  private copyDirectorySafe(src: string, dest: string): void {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      const lstat = fs.lstatSync(srcPath);
      if (lstat.isSymbolicLink()) {
        throw new Error(`Blocked symlink during extension install: ${entry.name}`);
      }
      if (lstat.isDirectory()) {
        this.copyDirectorySafe(srcPath, destPath);
      } else if (lstat.isFile()) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }

  private readIconAsDataUrl(rootDir: string, relPath: string | null): string | null {
    if (!relPath || relPath.includes('\0')) return null;
    const resolvedRoot = path.resolve(rootDir);
    const clean = relPath.replace(/^\/+/, '');
    const full = path.resolve(resolvedRoot, clean);
    // Strict separator check prevents sibling-directory prefix traversal (e.g. /ext vs /ext-secret)
    if (!full.startsWith(resolvedRoot + path.sep) || !fs.existsSync(full)) return null;
    const lstat = fs.lstatSync(full);
    if (lstat.isSymbolicLink() || !lstat.isFile()) return null;
    const ext = path.extname(full).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.svg'
            ? 'image/svg+xml'
            : ext === '.webp'
              ? 'image/webp'
              : null;
    if (!mime) return null;
    const buf = fs.readFileSync(full);
    if (buf.length > 256 * 1024) return null;
    return `data:${mime};base64,${buf.toString('base64')}`;
  }
}

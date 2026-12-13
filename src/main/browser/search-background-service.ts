import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PlatformRepository } from '@main/db/repositories/platform-repo';
import {
  DEFAULT_SEARCH_BACKGROUND_SETTINGS,
  type SearchBackgroundPosition,
  type SearchBackgroundPreview,
  type SearchBackgroundSettings
} from '@shared/types';

export const SETTING_SEARCH_BACKGROUND = 'ui.searchBackground';
export const MAX_BACKGROUND_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const SAFE_BG_ASSET_RE = /^bg-[a-f0-9]{16}\.(png|jpg|webp|gif|avif)$/;
const SAFE_STAGE_ASSET_RE = /^stage-[a-f0-9-]{8,40}\.(png|jpg|webp|gif|avif)$/;

export interface DetectedImageInfo {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/avif';
  ext: 'png' | 'jpg' | 'webp' | 'gif' | 'avif';
  width: number | null;
  height: number | null;
}

/**
 * Inspects actual image file header magic bytes and container metadata.
 * Rejects text files, SVG/XML scripts, HEIC/HEIF (unsupported by Chromium),
 * executables, and corrupted/zero-byte payloads regardless of filename extension.
 */
export function inspectImageBuffer(buf: Buffer): DetectedImageInfo {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    throw new Error('Selected file is empty or too small to be a valid image.');
  }

  // Reject XML/HTML/SVG payloads explicitly even if renamed with an image extension
  const headText = buf.subarray(0, Math.min(256, buf.length)).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html')
  ) {
    throw new Error('SVG and HTML files are not permitted as browser backgrounds.');
  }

  // Reject HEIC/HEIF cleanly with user-actionable guidance (unsupported in Electron Chromium)
  if (buf.length >= 16 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      throw new Error('HEIC/HEIF images are not supported. Please export or convert to PNG, JPG, or WebP.');
    }
    if (brand === 'avif' || brand === 'avis') {
      return { mimeType: 'image/avif', ext: 'avif', width: null, height: null };
    }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a &&
    buf.subarray(12, 16).toString('ascii') === 'IHDR'
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width < 1 || height < 1 || width > 16_384 || height > 16_384) {
      throw new Error('PNG image dimensions are invalid or exceed 16384px.');
    }
    return { mimeType: 'image/png', ext: 'png', width, height };
  }

  // JPEG: FF D8 FF ... validate basic SOF frame when present
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let offset = 2;
    let width: number | null = null;
    let height: number | null = null;
    while (offset + 4 <= buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2) {
        throw new Error('JPEG image header is corrupted.');
      }
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 9 <= buf.length) {
        height = buf.readUInt16BE(offset + 5);
        width = buf.readUInt16BE(offset + 7);
        if (width < 1 || height < 1 || width > 16_384 || height > 16_384) {
          throw new Error('JPEG image dimensions are invalid or exceed 16384px.');
        }
        break;
      }
      offset += 2 + segLen;
    }
    return { mimeType: 'image/jpeg', ext: 'jpg', width, height };
  }

  // WebP: RIFF....WEBP + VP8 / VP8L / VP8X
  if (
    buf.length >= 16 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (!['VP8 ', 'VP8L', 'VP8X'].includes(chunk)) {
      throw new Error('WebP image container is malformed.');
    }
    return { mimeType: 'image/webp', ext: 'webp', width: null, height: null };
  }

  // GIF87a / GIF89a
  if (buf.length >= 10) {
    const sig = buf.subarray(0, 6).toString('ascii');
    if (sig === 'GIF87a' || sig === 'GIF89a') {
      const width = buf.readUInt16LE(6);
      const height = buf.readUInt16LE(8);
      if (width < 1 || height < 1) {
        throw new Error('GIF image dimensions are invalid.');
      }
      return { mimeType: 'image/gif', ext: 'gif', width, height };
    }
  }

  throw new Error('Unsupported or corrupted image file. Supported formats: PNG, JPG/JPEG, WebP, GIF, and AVIF.');
}

function clampDimming(val: unknown): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : DEFAULT_SEARCH_BACKGROUND_SETTINGS.dimming;
  return Math.max(0, Math.min(70, Math.round(n)));
}

function clampBlurPx(val: unknown): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : DEFAULT_SEARCH_BACKGROUND_SETTINGS.blurPx;
  return Math.max(0, Math.min(16, Math.round(n)));
}

function normalizePosition(val: unknown): SearchBackgroundPosition {
  return val === 'contain' || val === 'center' ? val : 'cover';
}

export class SearchBackgroundService {
  public readonly baseDir: string;
  public readonly stagingDir: string;

  constructor(
    private readonly platformRepo: PlatformRepository,
    userDataDir: string
  ) {
    this.baseDir = path.join(userDataDir, 'search-backgrounds');
    this.stagingDir = path.join(this.baseDir, '_staging');
  }

  public init(): void {
    fs.mkdirSync(this.baseDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.stagingDir, { recursive: true, mode: 0o700 });
    // Clear any leftover abandoned staging previews cleanly on startup
    try {
      for (const entry of fs.readdirSync(this.stagingDir)) {
        this.safeDeleteFile(this.stagingDir, entry);
      }
    } catch {
      // non-fatal cleanup
    }
  }

  private safeDeleteFile(rootDir: string, fileName: string | null | undefined): void {
    if (!fileName) return;
    const baseName = path.basename(fileName);
    if (baseName !== fileName) return;
    const resolvedRoot = path.resolve(rootDir);
    const target = path.resolve(resolvedRoot, baseName);
    if (!target.startsWith(`${resolvedRoot}${path.sep}`)) return;
    try {
      const stat = fs.lstatSync(target);
      if (stat.isFile() || stat.isSymbolicLink()) {
        fs.unlinkSync(target);
      }
    } catch {
      // already absent or inaccessible
    }
  }

  private readStoredSettings(): SearchBackgroundSettings {
    const raw = this.platformRepo.getSetting<Partial<SearchBackgroundSettings>>(
      SETTING_SEARCH_BACKGROUND,
      {}
    );
    return {
      enabled: Boolean(raw?.enabled),
      assetId: typeof raw?.assetId === 'string' && SAFE_BG_ASSET_RE.test(raw.assetId) ? raw.assetId : null,
      originalName: typeof raw?.originalName === 'string' ? raw.originalName.slice(0, 180) : null,
      mimeType: typeof raw?.mimeType === 'string' ? raw.mimeType : null,
      fileSizeBytes: typeof raw?.fileSizeBytes === 'number' && raw.fileSizeBytes > 0 ? raw.fileSizeBytes : null,
      width: typeof raw?.width === 'number' && raw.width > 0 ? raw.width : null,
      height: typeof raw?.height === 'number' && raw.height > 0 ? raw.height : null,
      position: normalizePosition(raw?.position),
      dimming: clampDimming(raw?.dimming),
      blurPx: clampBlurPx(raw?.blurPx),
      updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : null
    };
  }

  private persistSettings(next: SearchBackgroundSettings): void {
    this.platformRepo.setSetting(SETTING_SEARCH_BACKGROUND, next);
  }

  public resolveSafeAssetPath(
    kind: 'bg' | 'staging',
    fileName: string
  ): { filePath: string; mimeType: string } | null {
    const validName = kind === 'bg' ? SAFE_BG_ASSET_RE.test(fileName) : SAFE_STAGE_ASSET_RE.test(fileName);
    if (!validName) return null;

    const root = path.resolve(kind === 'bg' ? this.baseDir : this.stagingDir);
    const target = path.resolve(root, fileName);
    if (!target.startsWith(`${root}${path.sep}`)) return null;

    try {
      const stat = fs.lstatSync(target);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 12 || stat.size > MAX_BACKGROUND_FILE_BYTES) {
        return null;
      }
      const ext = path.extname(fileName).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.avif': 'image/avif'
      };
      return {
        filePath: target,
        mimeType: mimeMap[ext] || 'application/octet-stream'
      };
    } catch {
      return null;
    }
  }

  public getResolvedState(): {
    settings: SearchBackgroundSettings;
    assetUrl: string | null;
    missing: boolean;
  } {
    const settings = this.readStoredSettings();
    if (!settings.assetId) {
      return { settings: { ...settings, enabled: false }, assetUrl: null, missing: false };
    }
    const resolved = this.resolveSafeAssetPath('bg', settings.assetId);
    if (!resolved) {
      return {
        settings,
        assetUrl: null,
        missing: true
      };
    }
    return {
      settings,
      assetUrl: `lavray-asset://bg/${settings.assetId}`,
      missing: false
    };
  }

  /**
   * Validates an arbitrary user-chosen file path and copies it atomically into _staging
   * so the user can preview before applying. Never persists or modifies the active background.
   */
  public validateAndStageFile(sourcePath: string): SearchBackgroundPreview {
    if (!sourcePath || typeof sourcePath !== 'string') {
      throw new Error('No image file path was provided.');
    }
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(sourcePath);
    } catch {
      throw new Error('Selected image file could not be accessed.');
    }
    if (stat.isSymbolicLink()) {
      throw new Error('Symbolic links are not allowed for security reasons.');
    }
    if (!stat.isFile()) {
      throw new Error('Selected item is not a regular image file.');
    }
    if (stat.size < 12) {
      throw new Error('Selected file is empty or too small to be a valid image.');
    }
    if (stat.size > MAX_BACKGROUND_FILE_BYTES) {
      throw new Error('Selected image exceeds the 20 MB maximum size limit.');
    }

    const bytes = fs.readFileSync(sourcePath);
    if (bytes.length > MAX_BACKGROUND_FILE_BYTES) {
      throw new Error('Selected image exceeds the 20 MB maximum size limit.');
    }

    const info = inspectImageBuffer(bytes);
    fs.mkdirSync(this.stagingDir, { recursive: true, mode: 0o700 });

    const stageId = `stage-${randomUUID().replace(/[^a-f0-9-]/g, '').slice(0, 32)}.${info.ext}`;
    const targetPath = path.join(this.stagingDir, stageId);
    const tmpPath = path.join(this.stagingDir, `.tmp-${randomUUID().slice(0, 12)}`);

    fs.writeFileSync(tmpPath, bytes, { mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);

    // Track staging metadata sidecar so apply knows original filename and dims without trusting renderer strings
    const meta = {
      originalName: path.basename(sourcePath).slice(0, 180),
      mimeType: info.mimeType,
      fileSizeBytes: bytes.length,
      width: info.width,
      height: info.height
    };
    fs.writeFileSync(`${targetPath}.json`, JSON.stringify(meta), { encoding: 'utf8', mode: 0o600 });

    return {
      stageId,
      previewUrl: `lavray-asset://staging/${stageId}`,
      ...meta
    };
  }

  public discardStagedFile(stageId: string): void {
    if (!SAFE_STAGE_ASSET_RE.test(stageId)) return;
    this.safeDeleteFile(this.stagingDir, stageId);
    this.safeDeleteFile(this.stagingDir, `${stageId}.json`);
  }

  public applyStagedImage(
    stageId: string,
    opts?: {
      position?: SearchBackgroundPosition;
      dimming?: number;
      blurPx?: number;
      enabled?: boolean;
    }
  ): { settings: SearchBackgroundSettings; assetUrl: string; missing: boolean } {
    const resolvedStage = this.resolveSafeAssetPath('staging', stageId);
    if (!resolvedStage) {
      throw new Error('Preview image expired or could not be found. Please select the image again.');
    }

    const bytes = fs.readFileSync(resolvedStage.filePath);
    const info = inspectImageBuffer(bytes);

    let meta: { originalName?: string; width?: number | null; height?: number | null } = {};
    try {
      meta = JSON.parse(fs.readFileSync(`${resolvedStage.filePath}.json`, 'utf8')) as typeof meta;
    } catch {
      // non-fatal
    }

    const digest = createHash('sha256').update(bytes).update(String(Date.now())).digest('hex').slice(0, 16);
    const assetId = `bg-${digest}.${info.ext}`;
    const destPath = path.join(this.baseDir, assetId);
    const tmpDest = path.join(this.baseDir, `.tmp-${randomUUID().slice(0, 12)}`);

    fs.mkdirSync(this.baseDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmpDest, bytes, { mode: 0o600 });
    fs.renameSync(tmpDest, destPath);

    const prev = this.readStoredSettings();
    const next: SearchBackgroundSettings = {
      enabled: opts?.enabled ?? true,
      assetId,
      originalName: meta.originalName || assetId,
      mimeType: info.mimeType,
      fileSizeBytes: bytes.length,
      width: meta.width ?? info.width,
      height: meta.height ?? info.height,
      position: opts?.position ? normalizePosition(opts.position) : prev.position,
      dimming: opts?.dimming !== undefined ? clampDimming(opts.dimming) : prev.dimming,
      blurPx: opts?.blurPx !== undefined ? clampBlurPx(opts.blurPx) : prev.blurPx,
      updatedAt: Date.now()
    };

    this.persistSettings(next);

    // Clean up previous managed asset (only if distinct) and temporary stage files
    if (prev.assetId && prev.assetId !== assetId) {
      this.safeDeleteFile(this.baseDir, prev.assetId);
    }
    this.discardStagedFile(stageId);

    return {
      settings: next,
      assetUrl: `lavray-asset://bg/${assetId}`,
      missing: false
    };
  }

  public updateOptions(patch: {
    enabled?: boolean;
    position?: SearchBackgroundPosition;
    dimming?: number;
    blurPx?: number;
  }): { settings: SearchBackgroundSettings; assetUrl: string | null; missing: boolean } {
    const prev = this.readStoredSettings();
    const next: SearchBackgroundSettings = {
      ...prev,
      ...(patch.enabled !== undefined ? { enabled: Boolean(patch.enabled) && Boolean(prev.assetId) } : {}),
      ...(patch.position !== undefined ? { position: normalizePosition(patch.position) } : {}),
      ...(patch.dimming !== undefined ? { dimming: clampDimming(patch.dimming) } : {}),
      ...(patch.blurPx !== undefined ? { blurPx: clampBlurPx(patch.blurPx) } : {}),
      updatedAt: Date.now()
    };
    this.persistSettings(next);
    return this.getResolvedState();
  }

  public resetToDefault(): { settings: SearchBackgroundSettings; assetUrl: null; missing: false } {
    const prev = this.readStoredSettings();
    if (prev.assetId) {
      this.safeDeleteFile(this.baseDir, prev.assetId);
    }
    // Also clean any leftover staging assets when resetting
    try {
      for (const entry of fs.readdirSync(this.stagingDir)) {
        this.safeDeleteFile(this.stagingDir, entry);
      }
    } catch {
      // non-fatal
    }
    const clean = { ...DEFAULT_SEARCH_BACKGROUND_SETTINGS, updatedAt: Date.now() };
    this.persistSettings(clean);
    return { settings: clean, assetUrl: null, missing: false };
  }

  /**
   * Exports current search background metadata and validated image bytes (up to maxBytes)
   * for encrypted account sync when a user is signed in.
   */
  public exportSyncedPayload(maxBytes = 5 * 1024 * 1024): {
    enabled: boolean;
    position: SearchBackgroundPosition;
    dimming: number;
    blurPx: number;
    originalName: string | null;
    mimeType: string | null;
    imageBase64: string | null;
    updatedAt: number | null;
  } {
    const cur = this.readStoredSettings();
    if (!cur.enabled || !cur.assetId) {
      return {
        enabled: false,
        position: cur.position,
        dimming: cur.dimming,
        blurPx: cur.blurPx,
        originalName: null,
        mimeType: null,
        imageBase64: null,
        updatedAt: cur.updatedAt
      };
    }
    const resolved = this.resolveSafeAssetPath('bg', cur.assetId);
    if (!resolved) {
      return {
        enabled: false,
        position: cur.position,
        dimming: cur.dimming,
        blurPx: cur.blurPx,
        originalName: null,
        mimeType: null,
        imageBase64: null,
        updatedAt: cur.updatedAt
      };
    }
    try {
      const buf = fs.readFileSync(resolved.filePath);
      if (buf.length > maxBytes) {
        return {
          enabled: false,
          position: cur.position,
          dimming: cur.dimming,
          blurPx: cur.blurPx,
          originalName: null,
          mimeType: null,
          imageBase64: null,
          updatedAt: cur.updatedAt
        };
      }
      return {
        enabled: true,
        position: cur.position,
        dimming: cur.dimming,
        blurPx: cur.blurPx,
        originalName: cur.originalName,
        mimeType: cur.mimeType,
        imageBase64: buf.toString('base64'),
        updatedAt: cur.updatedAt
      };
    } catch {
      return {
        enabled: false,
        position: cur.position,
        dimming: cur.dimming,
        blurPx: cur.blurPx,
        originalName: null,
        mimeType: null,
        imageBase64: null,
        updatedAt: cur.updatedAt
      };
    }
  }

  /**
   * Validates and restores a synced search background image from an account payload.
   */
  public restoreFromSyncedPayload(payload: {
    enabled?: boolean;
    position?: SearchBackgroundPosition;
    dimming?: number;
    blurPx?: number;
    originalName?: string | null;
    imageBase64?: string | null;
    updatedAt?: number | null;
  }): void {
    if (!payload.enabled || typeof payload.imageBase64 !== 'string' || !payload.imageBase64) {
      this.resetToDefault();
      return;
    }
    const bytes = Buffer.from(payload.imageBase64, 'base64');
    if (bytes.length === 0 || bytes.length > MAX_BACKGROUND_FILE_BYTES) {
      return;
    }
    const info = inspectImageBuffer(bytes);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const assetId = `bg-${hash}.${info.ext}`;
    if (!SAFE_BG_ASSET_RE.test(assetId)) return;

    this.init();
    const targetPath = path.join(this.baseDir, assetId);
    const tmpPath = path.join(this.baseDir, `.tmp-${randomUUID()}-${assetId}`);
    fs.writeFileSync(tmpPath, bytes, { mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);

    const prev = this.readStoredSettings();
    if (prev.assetId && prev.assetId !== assetId) {
      this.safeDeleteFile(this.baseDir, prev.assetId);
    }

    const next: SearchBackgroundSettings = {
      enabled: true,
      assetId,
      originalName:
        typeof payload.originalName === 'string' && payload.originalName.trim()
          ? path.basename(payload.originalName.trim()).slice(0, 180)
          : assetId,
      mimeType: info.mimeType,
      fileSizeBytes: bytes.length,
      width: info.width,
      height: info.height,
      position: normalizePosition(payload.position),
      dimming: clampDimming(payload.dimming),
      blurPx: clampBlurPx(payload.blurPx),
      updatedAt: typeof payload.updatedAt === 'number' ? payload.updatedAt : Date.now()
    };
    this.persistSettings(next);
  }
}

/**
 * Registers the read-only `lavray-asset://` protocol on an Electron session so custom
 * search backgrounds load securely from `<userData>/search-backgrounds` without exposing
 * `file://` access or embedding huge Base64 payloads in settings.
 */
export function registerSearchBackgroundProtocol(
  sess: Electron.Session,
  bgService: SearchBackgroundService
): void {
  sess.protocol.handle('lavray-asset', (request) => {
    try {
      const parsed = new URL(request.url);
      const kind = parsed.hostname === 'staging' ? 'staging' : parsed.hostname === 'bg' ? 'bg' : null;
      const fileName = parsed.pathname.replace(/^\/+/, '');
      if (!kind || !fileName) {
        return new Response('Not found', { status: 404 });
      }
      const resolved = bgService.resolveSafeAssetPath(kind, fileName);
      if (!resolved) {
        return new Response('Not found', { status: 404 });
      }
      const body = fs.readFileSync(resolved.filePath);
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': resolved.mimeType,
          'Access-Control-Allow-Origin': '*',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': kind === 'bg' ? 'public, max-age=31536000, immutable' : 'no-store'
        }
      });
    } catch {
      return new Response('Invalid asset request', { status: 400 });
    }
  });
}

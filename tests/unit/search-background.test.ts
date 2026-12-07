import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import {
  MAX_BACKGROUND_FILE_BYTES,
  SearchBackgroundService,
  inspectImageBuffer
} from '@main/browser/search-background-service';
import {
  SearchBackgroundApplySchema,
  SearchBackgroundOptionsSchema,
  SearchBackgroundStageSchema
} from '@shared/ipc-channels';

// Minimal valid 1x1 PNG bytes
export const VALID_1X1_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

// Minimal valid 1x1 lossless WebP header + VP8L chunk
export const VALID_1X1_WEBP = Buffer.from(
  '5249464624000000574542505650384c170000002f00000000000700100000000000000000000000',
  'hex'
);

// Minimal valid JPEG SOI + SOF0 (4x4) + EOI
export const VALID_JPEG_HEADER = Buffer.from(
  'ffd8ffe000104a46494600010100000100010000ffc0000b080004000401011100ffd9',
  'hex'
);

function makeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-bg-unit-'));
  const db = new LavrayDatabase(':memory:');
  const platformRepo = new PlatformRepository(db.db);
  const service = new SearchBackgroundService(platformRepo, dir);
  service.init();
  return { dir, db, platformRepo, service };
}

describe('SearchBackgroundService & Image Validation Security', () => {
  it('validates real PNG, JPEG, WebP, GIF, and AVIF signatures accurately', () => {
    const pngInfo = inspectImageBuffer(VALID_1X1_PNG);
    expect(pngInfo).toEqual({ mimeType: 'image/png', ext: 'png', width: 1, height: 1 });

    const jpgInfo = inspectImageBuffer(VALID_JPEG_HEADER);
    expect(jpgInfo).toEqual({ mimeType: 'image/jpeg', ext: 'jpg', width: 4, height: 4 });

    const webpInfo = inspectImageBuffer(VALID_1X1_WEBP);
    expect(webpInfo.mimeType).toBe('image/webp');
    expect(webpInfo.ext).toBe('webp');

    const gif = Buffer.from('GIF89a\x02\x00\x02\x00\x80\x00\x00');
    expect(inspectImageBuffer(gif)).toEqual({ mimeType: 'image/gif', ext: 'gif', width: 2, height: 2 });

    const avif = Buffer.from('\x00\x00\x00\x18ftypavif\x00\x00\x00\x00avifmif1');
    expect(inspectImageBuffer(avif).mimeType).toBe('image/avif');
  });

  it('rejects SVG scripts, HTML, HEIC/HEIF, corrupted headers, and empty buffers', () => {
    expect(() => inspectImageBuffer(Buffer.from('<svg onload="alert(1)"/>'))).toThrow(/SVG/i);
    expect(() => inspectImageBuffer(Buffer.from('<!DOCTYPE html><html></html>'))).toThrow(/not permitted/i);
    expect(() => inspectImageBuffer(Buffer.from('\x00\x00\x00\x18ftypheic\x00\x00\x00\x00'))).toThrow(/HEIC\/HEIF/i);
    expect(() => inspectImageBuffer(Buffer.from('not-an-image-at-all'))).toThrow(/Unsupported/i);
    expect(() => inspectImageBuffer(Buffer.from('tiny'))).toThrow(/empty|too small/i);

    // Corrupted zero-width PNG
    const badPng = Buffer.from(VALID_1X1_PNG);
    badPng.writeUInt32BE(0, 16);
    expect(() => inspectImageBuffer(badPng)).toThrow(/dimensions are invalid/i);
  });

  it('blocks symlinks and files exceeding the 20 MB limit cleanly', () => {
    const env = makeEnv();
    try {
      const realPng = path.join(env.dir, 'source.png');
      fs.writeFileSync(realPng, VALID_1X1_PNG);

      const linkPath = path.join(env.dir, 'symlink.png');
      fs.symlinkSync(realPng, linkPath);
      expect(() => env.service.validateAndStageFile(linkPath)).toThrow(/Symbolic links/i);

      const bigSparse = path.join(env.dir, 'huge.png');
      const fd = fs.openSync(bigSparse, 'w');
      fs.ftruncateSync(fd, MAX_BACKGROUND_FILE_BYTES + 1024);
      fs.closeSync(fd);
      expect(() => env.service.validateAndStageFile(bigSparse)).toThrow(/20 MB/i);
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it('recovers gracefully when an active stored background file is missing externally and never deletes unrelated files on reset', () => {
    const env = makeEnv();
    try {
      const userSrc = path.join(env.dir, 'wallpaper.png');
      fs.writeFileSync(userSrc, VALID_1X1_PNG);
      const unrelatedFile = path.join(env.dir, 'important-user-doc.txt');
      fs.writeFileSync(unrelatedFile, 'preserve-me', 'utf8');

      const preview = env.service.validateAndStageFile(userSrc);
      const applied = env.service.applyStagedImage(preview.stageId, {
        position: 'contain',
        dimming: 40,
        blurPx: 4
      });
      expect(applied.settings.enabled).toBe(true);
      expect(applied.assetUrl).toBe(`lavray-asset://bg/${applied.settings.assetId}`);

      // Delete the managed asset externally -> getResolvedState MUST not crash and should report missing=true, assetUrl=null
      const managedFile = path.join(env.service.baseDir, applied.settings.assetId!);
      fs.unlinkSync(managedFile);
      const recoveredState = env.service.getResolvedState();
      expect(recoveredState.assetUrl).toBeNull();
      expect(recoveredState.missing).toBe(true);

      // Reset removes active preference while never touching unrelated files outside search-backgrounds
      const resetState = env.service.resetToDefault();
      expect(resetState.settings.enabled).toBe(false);
      expect(resetState.settings.assetId).toBeNull();
      expect(fs.readFileSync(unrelatedFile, 'utf8')).toBe('preserve-me');
      expect(fs.readFileSync(userSrc)).toEqual(VALID_1X1_PNG);
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it('enforces strict IPC Zod validation and rejects path traversal in resolveSafeAssetPath', () => {
    const env = makeEnv();
    try {
      expect(SearchBackgroundStageSchema.safeParse({ stageId: '../etc/passwd' }).success).toBe(false);
      expect(SearchBackgroundApplySchema.safeParse({ stageId: 'stage-aabbccdd1122.png', dimming: 99 }).success).toBe(
        false
      );
      expect(SearchBackgroundApplySchema.safeParse({ stageId: 'stage-aabbccdd1122.png', blurPx: 8 }).success).toBe(
        true
      );
      expect(SearchBackgroundOptionsSchema.safeParse({ position: 'invalid' }).success).toBe(false);
      expect(env.service.resolveSafeAssetPath('bg', '../lavray.db')).toBeNull();
      expect(env.service.resolveSafeAssetPath('staging', 'stage-not-exist.png')).toBeNull();
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });
});

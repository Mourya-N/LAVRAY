import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { SearchBackgroundService } from '@main/browser/search-background-service';
import { VALID_1X1_PNG, VALID_1X1_WEBP } from '../unit/search-background.test';

describe('Search Background Storage & Persistence Integration', () => {
  it('stages preview without mutating active state, promotes atomically, replaces old assets, and persists across restart', () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-bg-int-'));
    const dbPath = path.join(userDataDir, 'lavray.db');
    const sourcePng = path.join(userDataDir, 'wall-one.png');
    const sourceWebp = path.join(userDataDir, 'wall-two.webp');
    fs.writeFileSync(sourcePng, VALID_1X1_PNG);
    fs.writeFileSync(sourceWebp, VALID_1X1_WEBP);

    try {
      // Boot 1
      const db1 = new LavrayDatabase(dbPath);
      const repo1 = new PlatformRepository(db1.db);
      const svc1 = new SearchBackgroundService(repo1, userDataDir);
      svc1.init();

      // Stage then discard -> must leave default background untouched and remove staging file
      const discardedStage = svc1.validateAndStageFile(sourcePng);
      expect(fs.existsSync(path.join(svc1.stagingDir, discardedStage.stageId))).toBe(true);
      svc1.discardStagedFile(discardedStage.stageId);
      expect(fs.existsSync(path.join(svc1.stagingDir, discardedStage.stageId))).toBe(false);
      expect(svc1.getResolvedState().assetUrl).toBeNull();

      // Stage PNG & Apply
      const stage1 = svc1.validateAndStageFile(sourcePng);
      const apply1 = svc1.applyStagedImage(stage1.stageId, {
        position: 'cover',
        dimming: 32,
        blurPx: 4
      });
      const firstAssetId = apply1.settings.assetId!;
      expect(fs.existsSync(path.join(svc1.baseDir, firstAssetId))).toBe(true);
      expect(fs.existsSync(path.join(svc1.stagingDir, stage1.stageId))).toBe(false);

      // Update options without changing file
      svc1.updateOptions({ position: 'center', dimming: 18, blurPx: 2 });
      db1.close();

      // Simulated App Restart (Boot 2)
      const db2 = new LavrayDatabase(dbPath);
      const repo2 = new PlatformRepository(db2.db);
      const svc2 = new SearchBackgroundService(repo2, userDataDir);
      svc2.init();

      const restored = svc2.getResolvedState();
      expect(restored.missing).toBe(false);
      expect(restored.settings.enabled).toBe(true);
      expect(restored.settings.assetId).toBe(firstAssetId);
      expect(restored.settings.position).toBe('center');
      expect(restored.settings.dimming).toBe(18);
      expect(restored.settings.blurPx).toBe(2);
      expect(restored.assetUrl).toBe(`lavray-asset://bg/${firstAssetId}`);

      // Replace with WebP -> old PNG asset MUST be deleted cleanly
      const stage2 = svc2.validateAndStageFile(sourceWebp);
      const apply2 = svc2.applyStagedImage(stage2.stageId);
      const secondAssetId = apply2.settings.assetId!;
      expect(secondAssetId).not.toBe(firstAssetId);
      expect(fs.existsSync(path.join(svc2.baseDir, firstAssetId))).toBe(false);
      expect(fs.existsSync(path.join(svc2.baseDir, secondAssetId))).toBe(true);

      // Reset -> asset removed, SQLite settings cleared
      const resetRes = svc2.resetToDefault();
      expect(resetRes.settings.enabled).toBe(false);
      expect(resetRes.assetUrl).toBeNull();
      expect(fs.existsSync(path.join(svc2.baseDir, secondAssetId))).toBe(false);
      db2.close();
    } finally {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});

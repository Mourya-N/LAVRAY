import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LIQUID_GLASS_PRESET_INTENSITY } from '../../src/shared/types';
import {
  applyLiquidGlassTokens,
  inferPresetFromIntensity,
  resolveLiquidGlassIntensity
} from '../../src/renderer/utils/liquid-glass';
import { LavrayDatabase } from '../../src/main/db/database';
import { PlatformRepository } from '../../src/main/db/repositories/platform-repo';

describe('LAVRAY Extreme Liquid Glass Design System & Persistence', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('defaults to Extreme (100%) and maps all four presets deterministically', () => {
    expect(resolveLiquidGlassIntensity(undefined, undefined)).toEqual({
      preset: 'extreme',
      intensity: 100,
      normalized: 1
    });
    expect(resolveLiquidGlassIntensity('balanced', undefined).intensity).toBe(LIQUID_GLASS_PRESET_INTENSITY.balanced);
    expect(resolveLiquidGlassIntensity('minimal', undefined).intensity).toBe(LIQUID_GLASS_PRESET_INTENSITY.minimal);
    expect(resolveLiquidGlassIntensity('off', undefined).intensity).toBe(LIQUID_GLASS_PRESET_INTENSITY.off);

    expect(inferPresetFromIntensity(100)).toBe('extreme');
    expect(inferPresetFromIntensity(60)).toBe('balanced');
    expect(inferPresetFromIntensity(25)).toBe('minimal');
    expect(inferPresetFromIntensity(0)).toBe('off');
  });

  it('updates centralized CSS custom properties immediately for Extreme, Balanced, Minimal, and Off', () => {
    const props = new Map<string, string>();
    const fakeRoot = {
      dataset: {} as Record<string, string>,
      style: {
        setProperty: (k: string, v: string) => props.set(k, v)
      }
    };
    (globalThis as { document?: unknown }).document = { documentElement: fakeRoot };

    applyLiquidGlassTokens('extreme', 100);
    expect(fakeRoot.dataset.glassPreset).toBe('extreme');
    expect(props.get('--lavray-glass-blur')).toBe('24.0px');
    expect(props.get('--lavray-glass-blur-frosted')).toBe('16.0px');
    expect(props.get('--lavray-glass-opacity-menu')).toBe('0.955');
    expect(props.get('--lavray-glass-blur-menu')).toBe('28.0px');
    expect(props.get('--lavray-glass-intensity')).toBe('1.000');

    applyLiquidGlassTokens('balanced', 60);
    expect(fakeRoot.dataset.glassPreset).toBe('balanced');
    expect(props.get('--lavray-glass-blur')).toBe('14.4px');
    expect(props.get('--lavray-glass-blur-frosted')).toBe('9.6px');
    expect(props.get('--lavray-glass-opacity-menu')).toBe('0.973');
    expect(props.get('--lavray-glass-intensity')).toBe('0.600');

    applyLiquidGlassTokens('minimal', 25);
    expect(fakeRoot.dataset.glassPreset).toBe('minimal');
    expect(props.get('--lavray-glass-blur')).toBe('6.0px');
    expect(props.get('--lavray-glass-blur-frosted')).toBe('4.0px');
    expect(props.get('--lavray-glass-opacity-menu')).toBe('0.989');
    expect(props.get('--lavray-glass-intensity')).toBe('0.250');

    applyLiquidGlassTokens('off', 0);
    expect(fakeRoot.dataset.glassPreset).toBe('off');
    expect(props.get('--lavray-glass-blur')).toBe('0.0px');
    expect(props.get('--lavray-glass-blur-frosted')).toBe('0.0px');
    expect(props.get('--lavray-glass-opacity-menu')).toBe('1.000');
    expect(props.get('--lavray-glass-intensity')).toBe('0.000');
  });

  it('persists Liquid Glass preset and intensity in SQLite PlatformRepository across restarts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-glass-persist-'));
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'lavray.db');

    const db1 = new LavrayDatabase(dbPath);
    const repo1 = new PlatformRepository(db1.db);
    expect(repo1.getSetting('ui.liquidGlassPreset', 'extreme')).toBe('extreme');
    expect(repo1.getSetting('ui.liquidGlassIntensity', 100)).toBe(100);

    repo1.setSetting('ui.liquidGlassPreset', 'balanced');
    repo1.setSetting('ui.liquidGlassIntensity', 60);
    db1.close();

    const db2 = new LavrayDatabase(dbPath);
    const repo2 = new PlatformRepository(db2.db);
    expect(repo2.getSetting('ui.liquidGlassPreset', 'extreme')).toBe('balanced');
    expect(repo2.getSetting('ui.liquidGlassIntensity', 100)).toBe(60);
    db2.close();
  });
});

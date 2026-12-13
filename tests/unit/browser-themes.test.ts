import { describe, expect, it } from 'vitest';
import {
  BROWSER_THEMES,
  buildAdaptiveThemeFromStats,
  getBrowserTheme,
  isBrowserThemeDark
} from '@shared/themes';

describe('browser-wide studio color themes', () => {
  it('defines the 4 uploaded reference themes plus complementary studio themes with unique ids', () => {
    const ids = BROWSER_THEMES.map((t) => t.id);
    expect(ids).toContain('midnight_horizon');
    expect(ids).toContain('lavender_dusk');
    expect(ids).toContain('nordic_slate');
    expect(ids).toContain('orchid_glow');
    expect(new Set(ids).size).toBe(ids.length);
    expect(BROWSER_THEMES.length).toBeGreaterThanOrEqual(8);
  });

  it('provides valid RGB triplet CSS tokens and ambient gradients for entire-browser theming', () => {
    const requiredKeys = [
      '--lavray-bg',
      '--lavray-shell',
      '--lavray-surface',
      '--lavray-text',
      '--lavray-accent',
      '--lavray-glass-tint'
    ];
    for (const theme of BROWSER_THEMES) {
      expect(theme.ambientGradient).toContain('gradient(');
      for (const key of requiredKeys) {
        expect(theme.cssVars[key]).toMatch(/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/);
      }
      expect(getBrowserTheme(theme.id)?.name).toBe(theme.name);
    }
  });

  it('classifies dark and light themes accurately', () => {
    expect(isBrowserThemeDark('midnight_horizon', false)).toBe(true);
    expect(isBrowserThemeDark('lavender_dusk', false)).toBe(true);
    expect(isBrowserThemeDark('nordic_slate', false)).toBe(true);
    expect(isBrowserThemeDark('orchid_glow', false)).toBe(true);
    expect(isBrowserThemeDark('lavender_mist', true)).toBe(false);
    expect(isBrowserThemeDark('ocean_frost', true)).toBe(false);
    expect(isBrowserThemeDark('system', true)).toBe(true);
    expect(isBrowserThemeDark('system', false)).toBe(false);
    expect(isBrowserThemeDark('adaptive', false, true)).toBe(true);
    expect(isBrowserThemeDark('adaptive', true, false)).toBe(false);
  });

  it('generates calibrated dark and light adaptive themes from image color stats', () => {
    const darkPalette = buildAdaptiveThemeFromStats({
      avgR: 22,
      avgG: 30,
      avgB: 72,
      accentR: 139,
      accentG: 92,
      accentB: 246,
      hasAccent: true
    });
    expect(darkPalette.isDark).toBe(true);
    expect(darkPalette.cssVars['--lavray-bg']).toMatch(/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/);
    expect(darkPalette.cssVars['--lavray-accent']).toMatch(/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/);
    expect(darkPalette.ambientGradient).toContain('gradient(');

    const lightPalette = buildAdaptiveThemeFromStats({
      avgR: 235,
      avgG: 226,
      avgB: 248,
      accentR: 236,
      accentG: 72,
      accentB: 153,
      hasAccent: true
    });
    expect(lightPalette.isDark).toBe(false);
    expect(lightPalette.cssVars['--lavray-bg']).toMatch(/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/);
  });
});

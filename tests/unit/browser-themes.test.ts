import { describe, expect, it } from 'vitest';
import {
  BROWSER_THEMES,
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
  });
});

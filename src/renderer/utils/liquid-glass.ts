import { LIQUID_GLASS_PRESET_INTENSITY, type LiquidGlassPreset } from '@shared/types';

export function resolveLiquidGlassIntensity(
  preset?: LiquidGlassPreset,
  intensity?: number
): { preset: LiquidGlassPreset; intensity: number; normalized: number } {
  const resolvedPreset: LiquidGlassPreset = preset ?? 'extreme';
  const rawIntensity =
    typeof intensity === 'number' && Number.isFinite(intensity)
      ? Math.max(0, Math.min(100, Math.round(intensity)))
      : LIQUID_GLASS_PRESET_INTENSITY[resolvedPreset];

  return {
    preset: resolvedPreset,
    intensity: rawIntensity,
    normalized: rawIntensity / 100
  };
}

export function inferPresetFromIntensity(intensity: number): LiquidGlassPreset {
  if (intensity <= 0) return 'off';
  if (intensity <= 35) return 'minimal';
  if (intensity <= 75) return 'balanced';
  return 'extreme';
}

/**
 * Applies LAVRAY's 4-material Liquid Glass design tokens to documentElement:
 * - Material A (Liquid Glass): primary floating surfaces, omnibox, active tab, composer
 * - Material B (Frosted Glass): sidebar, HAYA panel, settings rail, search header
 * - Material C (Clear Glass): quiet toolbar buttons, inactive tabs, segmented tracks
 * - Material D (Solid Material): Off mode & high-contrast fallback
 */
export function applyLiquidGlassTokens(preset?: LiquidGlassPreset, intensity?: number): void {
  const root = document.documentElement;
  const resolved = resolveLiquidGlassIntensity(preset, intensity);
  const n = resolved.normalized;

  root.dataset.glassPreset = resolved.preset;
  root.style.setProperty('--lavray-glass-intensity', n.toFixed(3));

  // Material A — Liquid Glass (optical clarity + high saturation + crisp specular rim)
  root.style.setProperty('--lavray-glass-blur', `${(n * 24).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-saturation', (1 + n * 0.85).toFixed(2));
  root.style.setProperty('--lavray-glass-brightness', (1 + n * 0.025).toFixed(3));
  root.style.setProperty('--lavray-glass-opacity-primary', (1 - n * 0.38).toFixed(3));

  // Material B — Frosted Glass (calm, higher opacity for sustained reading)
  root.style.setProperty('--lavray-glass-blur-frosted', `${(n * 16).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-blur-subtle', `${(n * 16).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-opacity-secondary', (1 - n * 0.16).toFixed(3));

  // Material C — Clear Glass (visually quiet until hovered/selected)
  root.style.setProperty('--lavray-glass-opacity-subtle', (1 - n * 0.56).toFixed(3));

  // Material E — Menu / Popover Glass (high-opacity optical glass so underlying text never bleeds through)
  root.style.setProperty('--lavray-glass-opacity-menu', (1 - n * 0.045).toFixed(3));
  root.style.setProperty('--lavray-glass-blur-menu', `${(n * 28).toFixed(1)}px`);

  // Directional edge lighting, specular rim, and elevation depth
  root.style.setProperty('--lavray-glass-border-opacity', (0.14 + n * 0.44).toFixed(3));
  root.style.setProperty('--lavray-glass-highlight-opacity', (n * 0.72).toFixed(3));
  root.style.setProperty('--lavray-glass-reflection-opacity', (n * 0.26).toFixed(3));
  root.style.setProperty('--lavray-glass-thickness-opacity', (n * 0.12).toFixed(3));
  root.style.setProperty('--lavray-glass-shadow-strength', n.toFixed(3));
  root.style.setProperty('--lavray-glass-animation-duration', `${Math.round(120 + n * 90)}ms`);
}

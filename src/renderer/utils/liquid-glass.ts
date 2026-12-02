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
 * Applies the 4-tier LAVRAY Liquid Glass material tokens to documentElement:
 * - Material A (Liquid Glass): primary floating surfaces, omnibox, search capsules
 * - Material B (Frosted Glass): sidebar, settings panels, search results, HAYA Agent
 * - Material C (Clear Glass): toolbar icon buttons, inactive tabs, subtle pills
 * - Material D (Solid Material): Off mode & high-contrast fallback
 */
export function applyLiquidGlassTokens(preset?: LiquidGlassPreset, intensity?: number): void {
  const root = document.documentElement;
  const resolved = resolveLiquidGlassIntensity(preset, intensity);
  const n = resolved.normalized;

  root.dataset.glassPreset = resolved.preset;
  root.style.setProperty('--lavray-glass-intensity', n.toFixed(3));

  // Material A — Liquid Glass (richer diffusion + saturation + specular rim)
  root.style.setProperty('--lavray-glass-blur', `${(n * 26).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-saturation', (1 + n * 0.72).toFixed(2));
  root.style.setProperty('--lavray-glass-brightness', (1 + n * 0.03).toFixed(3));
  root.style.setProperty('--lavray-glass-opacity-primary', (1 - n * 0.36).toFixed(3));

  // Material B — Frosted Glass (calmer, higher opacity for text legibility)
  root.style.setProperty('--lavray-glass-blur-frosted', `${(n * 16).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-blur-subtle', `${(n * 16).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-opacity-secondary', (1 - n * 0.20).toFixed(3));

  // Material C — Clear Glass (lightweight, minimal/no heavy blur)
  root.style.setProperty('--lavray-glass-opacity-subtle', (1 - n * 0.48).toFixed(3));

  // Edge lighting, specular rim, transmission, and depth
  root.style.setProperty('--lavray-glass-border-opacity', (0.16 + n * 0.46).toFixed(3));
  root.style.setProperty('--lavray-glass-highlight-opacity', (n * 0.80).toFixed(3));
  root.style.setProperty('--lavray-glass-reflection-opacity', (n * 0.38).toFixed(3));
  root.style.setProperty('--lavray-glass-thickness-opacity', (n * 0.14).toFixed(3));
  root.style.setProperty('--lavray-glass-shadow-strength', n.toFixed(3));
  root.style.setProperty('--lavray-glass-animation-duration', `${Math.round(130 + n * 95)}ms`);
}

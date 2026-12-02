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

export function applyLiquidGlassTokens(preset?: LiquidGlassPreset, intensity?: number): void {
  const root = document.documentElement;
  const resolved = resolveLiquidGlassIntensity(preset, intensity);
  const n = resolved.normalized;

  root.dataset.glassPreset = resolved.preset;
  root.style.setProperty('--lavray-glass-intensity', n.toFixed(3));
  root.style.setProperty('--lavray-glass-blur', `${(n * 24).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-blur-subtle', `${(n * 12).toFixed(1)}px`);
  root.style.setProperty('--lavray-glass-saturation', (1 + n * 0.65).toFixed(2));
  root.style.setProperty('--lavray-glass-opacity-primary', (1 - n * 0.32).toFixed(3));
  root.style.setProperty('--lavray-glass-opacity-secondary', (1 - n * 0.22).toFixed(3));
  root.style.setProperty('--lavray-glass-opacity-subtle', (1 - n * 0.42).toFixed(3));
  root.style.setProperty('--lavray-glass-border-opacity', (0.16 + n * 0.42).toFixed(3));
  root.style.setProperty('--lavray-glass-highlight-opacity', (n * 0.72).toFixed(3));
  root.style.setProperty('--lavray-glass-reflection-opacity', (n * 0.34).toFixed(3));
  root.style.setProperty('--lavray-glass-shadow-strength', n.toFixed(3));
  root.style.setProperty('--lavray-glass-animation-duration', `${Math.round(140 + n * 100)}ms`);
}

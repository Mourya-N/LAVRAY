export type ThemeMode =
  | 'light'
  | 'dark'
  | 'system'
  | 'adaptive'
  | 'midnight_horizon'
  | 'lavender_dusk'
  | 'nordic_slate'
  | 'orchid_glow'
  | 'emerald_aurora'
  | 'crimson_velvet'
  | 'lavender_mist'
  | 'ocean_frost';

export interface BrowserThemeDefinition {
  id: Exclude<ThemeMode, 'light' | 'dark' | 'system'>;
  name: string;
  description: string;
  isDark: boolean;
  /** Preview swatch stops [dot/accent, primary bg, secondary bg] */
  swatch: [string, string, string];
  /** Full-canvas ambient gradient matching the theme's color atmosphere */
  ambientGradient: string;
  /** CSS custom property overrides (RGB triplets where Tailwind expects `<alpha-value>`) */
  cssVars: Record<string, string>;
}

export const BROWSER_THEMES: readonly BrowserThemeDefinition[] = [
  {
    id: 'midnight_horizon',
    name: 'Midnight Horizon',
    description: 'Deep indigo navy fading into plum-rose',
    isDark: true,
    swatch: ['#8B5CF6', '#101F4A', '#3B1D4A'],
    ambientGradient:
      'radial-gradient(64% 72% at 22% 24%, rgba(30, 58, 138, 0.72) 0%, transparent 72%), radial-gradient(62% 72% at 82% 74%, rgba(88, 28, 88, 0.65) 0%, transparent 70%), linear-gradient(115deg, #0B1536 0%, #15183B 48%, #281434 100%)',
    cssVars: {
      '--lavray-bg': '13 20 46',
      '--lavray-shell': '18 25 56',
      '--lavray-surface': '24 31 66',
      '--lavray-elevated': '34 41 82',
      '--lavray-hover': '46 53 98',
      '--lavray-border': '58 64 114',
      '--lavray-border-strong': '90 96 154',
      '--lavray-text': '242 244 252',
      '--lavray-secondary': '196 202 228',
      '--lavray-muted': '138 145 178',
      '--lavray-accent': '167 139 250',
      '--lavray-accent-fg': '12 13 28',
      '--lavray-periwinkle': '96 165 250',
      '--lavray-cyan': '56 189 248',
      '--lavray-lavender': '192 132 252',
      '--lavray-glass-tint': '22 28 58',
      '--lavray-glass-tint-secondary': '16 21 48',
      '--lavray-glass-tint-subtle': '32 38 74',
      '--lavray-glass-rim': '216 224 255'
    }
  },
  {
    id: 'lavender_dusk',
    name: 'Lavender Dusk',
    description: 'Twilight violet glow into deep indigo',
    isDark: true,
    swatch: ['#818CF8', '#3B2878', '#131635'],
    ambientGradient:
      'radial-gradient(66% 74% at 32% 26%, rgba(88, 56, 168, 0.72) 0%, transparent 72%), radial-gradient(58% 68% at 86% 80%, rgba(19, 22, 53, 0.85) 0%, transparent 70%), linear-gradient(125deg, #2B1C5A 0%, #1F1B4A 52%, #111430 100%)',
    cssVars: {
      '--lavray-bg': '25 22 62',
      '--lavray-shell': '32 28 76',
      '--lavray-surface': '40 35 90',
      '--lavray-elevated': '52 46 108',
      '--lavray-hover': '64 58 126',
      '--lavray-border': '76 68 142',
      '--lavray-border-strong': '108 98 182',
      '--lavray-text': '244 242 255',
      '--lavray-secondary': '204 198 236',
      '--lavray-muted': '148 142 186',
      '--lavray-accent': '165 180 252',
      '--lavray-accent-fg': '16 14 38',
      '--lavray-periwinkle': '129 140 248',
      '--lavray-cyan': '167 139 250',
      '--lavray-lavender': '196 181 253',
      '--lavray-glass-tint': '36 30 82',
      '--lavray-glass-tint-secondary': '26 22 64',
      '--lavray-glass-tint-subtle': '48 40 102',
      '--lavray-glass-rim': '228 222 255'
    }
  },
  {
    id: 'nordic_slate',
    name: 'Nordic Slate',
    description: 'Minimal charcoal slate with cool mist',
    isDark: true,
    swatch: ['#64748B', '#1F2937', '#0D111A'],
    ambientGradient:
      'radial-gradient(54% 62% at 50% 24%, rgba(51, 65, 85, 0.56) 0%, transparent 72%), linear-gradient(180deg, #131924 0%, #0E121B 58%, #0B0E15 100%)',
    cssVars: {
      '--lavray-bg': '13 17 26',
      '--lavray-shell': '18 24 35',
      '--lavray-surface': '24 31 45',
      '--lavray-elevated': '33 42 59',
      '--lavray-hover': '43 54 74',
      '--lavray-border': '52 64 86',
      '--lavray-border-strong': '78 93 122',
      '--lavray-text': '240 244 249',
      '--lavray-secondary': '186 196 212',
      '--lavray-muted': '128 139 158',
      '--lavray-accent': '125 211 252',
      '--lavray-accent-fg': '11 15 24',
      '--lavray-periwinkle': '148 163 184',
      '--lavray-cyan': '56 189 248',
      '--lavray-lavender': '148 163 184',
      '--lavray-glass-tint': '22 28 40',
      '--lavray-glass-tint-secondary': '16 21 31',
      '--lavray-glass-tint-subtle': '31 39 54',
      '--lavray-glass-rim': '218 228 244'
    }
  },
  {
    id: 'orchid_glow',
    name: 'Orchid Glow',
    description: 'Royal violet into warm orchid plum',
    isDark: true,
    swatch: ['#D946EF', '#231445', '#5C2455'],
    ambientGradient:
      'radial-gradient(62% 70% at 76% 24%, rgba(126, 38, 108, 0.65) 0%, transparent 72%), radial-gradient(62% 72% at 20% 78%, rgba(45, 22, 92, 0.78) 0%, transparent 72%), linear-gradient(120deg, #1E113A 0%, #2C1647 48%, #3F193E 100%)',
    cssVars: {
      '--lavray-bg': '33 19 56',
      '--lavray-shell': '42 23 68',
      '--lavray-surface': '52 28 80',
      '--lavray-elevated': '66 36 98',
      '--lavray-hover': '80 44 116',
      '--lavray-border': '94 52 128',
      '--lavray-border-strong': '132 76 168',
      '--lavray-text': '250 242 252',
      '--lavray-secondary': '218 194 228',
      '--lavray-muted': '164 134 178',
      '--lavray-accent': '232 121 249',
      '--lavray-accent-fg': '26 10 38',
      '--lavray-periwinkle': '192 132 252',
      '--lavray-cyan': '244 114 182',
      '--lavray-lavender': '232 121 249',
      '--lavray-glass-tint': '46 24 72',
      '--lavray-glass-tint-secondary': '34 18 56',
      '--lavray-glass-tint-subtle': '60 32 90',
      '--lavray-glass-rim': '245 218 252'
    }
  },
  {
    id: 'emerald_aurora',
    name: 'Emerald Aurora',
    description: 'Deep pine obsidian with aurora teal',
    isDark: true,
    swatch: ['#34D399', '#0D332D', '#0A191E'],
    ambientGradient:
      'radial-gradient(64% 70% at 24% 24%, rgba(16, 85, 72, 0.68) 0%, transparent 72%), radial-gradient(60% 68% at 82% 78%, rgba(15, 52, 82, 0.62) 0%, transparent 70%), linear-gradient(120deg, #071917 0%, #0B2422 50%, #091724 100%)',
    cssVars: {
      '--lavray-bg': '9 26 24',
      '--lavray-shell': '13 35 33',
      '--lavray-surface': '17 44 42',
      '--lavray-elevated': '24 58 55',
      '--lavray-hover': '32 72 68',
      '--lavray-border': '42 82 78',
      '--lavray-border-strong': '64 116 110',
      '--lavray-text': '238 250 247',
      '--lavray-secondary': '180 218 210',
      '--lavray-muted': '122 164 156',
      '--lavray-accent': '52 211 153',
      '--lavray-accent-fg': '7 24 20',
      '--lavray-periwinkle': '45 212 191',
      '--lavray-cyan': '56 189 248',
      '--lavray-lavender': '52 211 153',
      '--lavray-glass-tint': '15 39 37',
      '--lavray-glass-tint-secondary': '10 29 28',
      '--lavray-glass-tint-subtle': '22 52 49',
      '--lavray-glass-rim': '210 248 238'
    }
  },
  {
    id: 'crimson_velvet',
    name: 'Crimson Velvet',
    description: 'Smoked burgundy fading into dark plum',
    isDark: true,
    swatch: ['#FB7185', '#421426', '#1B1028'],
    ambientGradient:
      'radial-gradient(64% 70% at 24% 26%, rgba(112, 24, 52, 0.66) 0%, transparent 72%), radial-gradient(60% 68% at 84% 76%, rgba(44, 20, 68, 0.72) 0%, transparent 70%), linear-gradient(120deg, #1E0B14 0%, #2B1020 50%, #190E26 100%)',
    cssVars: {
      '--lavray-bg': '29 12 22',
      '--lavray-shell': '38 16 29',
      '--lavray-surface': '48 21 37',
      '--lavray-elevated': '62 28 48',
      '--lavray-hover': '76 36 59',
      '--lavray-border': '92 44 70',
      '--lavray-border-strong': '128 66 98',
      '--lavray-text': '252 242 245',
      '--lavray-secondary': '224 192 204',
      '--lavray-muted': '168 130 145',
      '--lavray-accent': '251 113 133',
      '--lavray-accent-fg': '30 8 16',
      '--lavray-periwinkle': '244 114 182',
      '--lavray-cyan': '251 113 133',
      '--lavray-lavender': '192 132 252',
      '--lavray-glass-tint': '44 18 33',
      '--lavray-glass-tint-secondary': '32 13 24',
      '--lavray-glass-tint-subtle': '58 25 44',
      '--lavray-glass-rim': '252 218 228'
    }
  },
  {
    id: 'lavender_mist',
    name: 'Lavender Mist',
    description: 'Airy ivory lavender with soft rose mist',
    isDark: false,
    swatch: ['#8B5CF6', '#EDE9FE', '#FCE7F3'],
    ambientGradient:
      'radial-gradient(66% 62% at 18% 18%, rgba(196, 181, 253, 0.45) 0%, transparent 72%), radial-gradient(60% 60% at 86% 82%, rgba(244, 114, 182, 0.24) 0%, transparent 70%), linear-gradient(125deg, #F6F4FF 0%, #F2EEFE 52%, #FDF2F8 100%)',
    cssVars: {
      '--lavray-bg': '246 244 255',
      '--lavray-shell': '238 234 252',
      '--lavray-surface': '255 254 255',
      '--lavray-elevated': '230 224 248',
      '--lavray-hover': '220 212 244',
      '--lavray-border': '212 204 236',
      '--lavray-border-strong': '180 168 216',
      '--lavray-text': '26 18 46',
      '--lavray-secondary': '72 60 104',
      '--lavray-muted': '114 102 146',
      '--lavray-accent': '109 40 217',
      '--lavray-accent-fg': '255 255 255',
      '--lavray-periwinkle': '167 139 250',
      '--lavray-cyan': '244 114 182',
      '--lavray-lavender': '192 132 252',
      '--lavray-glass-tint': '252 250 255',
      '--lavray-glass-tint-secondary': '242 238 254',
      '--lavray-glass-tint-subtle': '234 228 250',
      '--lavray-glass-rim': '255 255 255'
    }
  },
  {
    id: 'ocean_frost',
    name: 'Ocean Frost',
    description: 'Crisp coastal ice-blue and glacial white',
    isDark: false,
    swatch: ['#0284C7', '#E0F2FE', '#EDE9FE'],
    ambientGradient:
      'radial-gradient(64% 62% at 20% 18%, rgba(125, 211, 252, 0.42) 0%, transparent 72%), radial-gradient(58% 60% at 86% 80%, rgba(147, 197, 253, 0.34) 0%, transparent 70%), linear-gradient(125deg, #F0F9FF 0%, #EBF6FE 54%, #F1F5FE 100%)',
    cssVars: {
      '--lavray-bg': '240 248 255',
      '--lavray-shell': '230 242 252',
      '--lavray-surface': '253 255 255',
      '--lavray-elevated': '218 234 248',
      '--lavray-hover': '206 226 244',
      '--lavray-border': '198 219 238',
      '--lavray-border-strong': '162 192 220',
      '--lavray-text': '15 28 46',
      '--lavray-secondary': '56 76 102',
      '--lavray-muted': '98 118 144',
      '--lavray-accent': '2 132 199',
      '--lavray-accent-fg': '255 255 255',
      '--lavray-periwinkle': '56 189 248',
      '--lavray-cyan': '125 211 252',
      '--lavray-lavender': '129 140 248',
      '--lavray-glass-tint': '248 252 255',
      '--lavray-glass-tint-secondary': '236 246 254',
      '--lavray-glass-tint-subtle': '224 238 250',
      '--lavray-glass-rim': '255 255 255'
    }
  }
] as const;

export const BROWSER_THEME_MAP: Record<string, BrowserThemeDefinition> = Object.fromEntries(
  BROWSER_THEMES.map((t) => [t.id, t])
);

export function getBrowserTheme(theme: ThemeMode | string | undefined): BrowserThemeDefinition | null {
  if (!theme) return null;
  return BROWSER_THEME_MAP[theme] ?? null;
}

export interface AdaptiveThemePalette {
  isDark: boolean;
  ambientGradient: string;
  cssVars: Record<string, string>;
}

export function isBrowserThemeDark(
  theme: ThemeMode | string | undefined,
  systemPrefersDark: boolean,
  adaptiveIsDark?: boolean
): boolean {
  if (!theme || theme === 'light') return false;
  if (theme === 'dark') return true;
  if (theme === 'system') return systemPrefersDark;
  if (theme === 'adaptive') return Boolean(adaptiveIsDark);
  return BROWSER_THEME_MAP[theme]?.isDark ?? false;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number
): [number, number, number] {
  const wb = Math.max(0, Math.min(1, weightB));
  const wa = 1 - wb;
  return [
    clampByte(a[0] * wa + b[0] * wb),
    clampByte(a[1] * wa + b[1] * wb),
    clampByte(a[2] * wa + b[2] * wb)
  ];
}

function rgbStr(c: [number, number, number]): string {
  return `${c[0]} ${c[1]} ${c[2]}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    clampByte(hue2rgb(p, q, h) * 255),
    clampByte(hue2rgb(p, q, h - 1 / 3) * 255)
  ];
}

/**
 * Generates a high-contrast browser-wide theme palette calibrated from an image's
 * dominant average RGB and most vibrant chromatic accent RGB.
 */
export function buildAdaptiveThemeFromStats(stats: {
  avgR: number;
  avgG: number;
  avgB: number;
  accentR: number;
  accentG: number;
  accentB: number;
  hasAccent: boolean;
}): AdaptiveThemePalette {
  const avg: [number, number, number] = [
    clampByte(stats.avgR),
    clampByte(stats.avgG),
    clampByte(stats.avgB)
  ];
  const luminance = (0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]) / 255;
  const isDark = luminance < 0.54;

  const rawAccent: [number, number, number] = stats.hasAccent
    ? [clampByte(stats.accentR), clampByte(stats.accentG), clampByte(stats.accentB)]
    : isDark
      ? [152, 138, 255]
      : [82, 67, 194];

  const [ah, as, al] = rgbToHsl(rawAccent[0], rawAccent[1], rawAccent[2]);
  const calibratedAccent = hslToRgb(
    ah,
    Math.max(0.45, Math.min(0.88, as || 0.65)),
    isDark ? Math.max(0.65, Math.min(0.76, al)) : Math.max(0.38, Math.min(0.48, al))
  );

  if (isDark) {
    const bg = mixRgb(avg, [12, 14, 24], 0.72);
    const shell = mixRgb(bg, [255, 255, 255], 0.05);
    const surface = mixRgb(bg, [255, 255, 255], 0.09);
    const elevated = mixRgb(bg, [255, 255, 255], 0.14);
    const hover = mixRgb(bg, [255, 255, 255], 0.2);
    const border = mixRgb(bg, [255, 255, 255], 0.24);
    const borderStrong = mixRgb(bg, [255, 255, 255], 0.36);
    const rim = mixRgb(calibratedAccent, [255, 255, 255], 0.72);

    return {
      isDark: true,
      ambientGradient: `radial-gradient(64% 70% at 22% 24%, rgba(${calibratedAccent[0]}, ${calibratedAccent[1]}, ${calibratedAccent[2]}, 0.32) 0%, transparent 72%), radial-gradient(60% 68% at 82% 78%, rgba(${avg[0]}, ${avg[1]}, ${avg[2]}, 0.36) 0%, transparent 70%), linear-gradient(125deg, rgb(${rgbStr(bg)}) 0%, rgb(${rgbStr(shell)}) 100%)`,
      cssVars: {
        '--lavray-bg': rgbStr(bg),
        '--lavray-shell': rgbStr(shell),
        '--lavray-surface': rgbStr(surface),
        '--lavray-elevated': rgbStr(elevated),
        '--lavray-hover': rgbStr(hover),
        '--lavray-border': rgbStr(border),
        '--lavray-border-strong': rgbStr(borderStrong),
        '--lavray-text': '242 244 252',
        '--lavray-secondary': '196 202 224',
        '--lavray-muted': '138 145 170',
        '--lavray-accent': rgbStr(calibratedAccent),
        '--lavray-accent-fg': '12 14 24',
        '--lavray-periwinkle': rgbStr(calibratedAccent),
        '--lavray-cyan': rgbStr(mixRgb(calibratedAccent, [125, 211, 252], 0.45)),
        '--lavray-lavender': rgbStr(mixRgb(calibratedAccent, [192, 132, 252], 0.45)),
        '--lavray-glass-tint': rgbStr(surface),
        '--lavray-glass-tint-secondary': rgbStr(bg),
        '--lavray-glass-tint-subtle': rgbStr(elevated),
        '--lavray-glass-rim': rgbStr(rim)
      }
    };
  }

  const bg = mixRgb(avg, [248, 249, 253], 0.8);
  const shell = mixRgb(bg, [20, 24, 48], 0.04);
  const surface = mixRgb(bg, [255, 255, 255], 0.88);
  const elevated = mixRgb(bg, [20, 24, 48], 0.08);
  const hover = mixRgb(bg, [20, 24, 48], 0.12);
  const border = mixRgb(bg, [20, 24, 48], 0.16);
  const borderStrong = mixRgb(bg, [20, 24, 48], 0.28);

  return {
    isDark: false,
    ambientGradient: `radial-gradient(66% 62% at 18% 18%, rgba(${calibratedAccent[0]}, ${calibratedAccent[1]}, ${calibratedAccent[2]}, 0.22) 0%, transparent 72%), radial-gradient(58% 60% at 84% 80%, rgba(${avg[0]}, ${avg[1]}, ${avg[2]}, 0.24) 0%, transparent 70%), linear-gradient(125deg, rgb(${rgbStr(bg)}) 0%, rgb(${rgbStr(surface)}) 100%)`,
    cssVars: {
      '--lavray-bg': rgbStr(bg),
      '--lavray-shell': rgbStr(shell),
      '--lavray-surface': rgbStr(surface),
      '--lavray-elevated': rgbStr(elevated),
      '--lavray-hover': rgbStr(hover),
      '--lavray-border': rgbStr(border),
      '--lavray-border-strong': rgbStr(borderStrong),
      '--lavray-text': '18 20 30',
      '--lavray-secondary': '66 70 88',
      '--lavray-muted': '108 112 132',
      '--lavray-accent': rgbStr(calibratedAccent),
      '--lavray-accent-fg': '255 255 255',
      '--lavray-periwinkle': rgbStr(calibratedAccent),
      '--lavray-cyan': rgbStr(mixRgb(calibratedAccent, [125, 211, 252], 0.45)),
      '--lavray-lavender': rgbStr(mixRgb(calibratedAccent, [192, 132, 252], 0.45)),
      '--lavray-glass-tint': rgbStr(surface),
      '--lavray-glass-tint-secondary': rgbStr(shell),
      '--lavray-glass-tint-subtle': rgbStr(elevated),
      '--lavray-glass-rim': '255 255 255'
    }
  };
}

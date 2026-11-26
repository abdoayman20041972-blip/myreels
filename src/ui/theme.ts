/**
 * Design tokens — the LIGHT identity (design plan, phase 1).
 *
 * Navy ink for text and primary buttons, ONE signature color (the accent,
 * user-selectable) that lights the active element. Every screen reads its
 * colors from this file: no hex or rgba literals inside screens (the few
 * overlay tints that sit on top of VIDEO live in `overlay` / `playerColors`
 * below because the player stays dark by design).
 */
const INK = '#0B1B3A';

export const colors = {
  background: '#F3F5F8',
  surface: '#FFFFFF',
  elevated: '#EEF1F6',
  raised: '#E4E9F1',
  border: 'rgba(11,27,58,0.08)',
  borderStrong: 'rgba(11,27,58,0.16)',
  /** Primary text, icons and primary buttons: the navy ink. */
  text: INK,
  textSecondary: '#5B6784',
  textTertiary: '#5C687F', // WCAG AA on every light surface (4.6-5.6:1; the old #9AA4BA was 2.1-2.5)
  /** Default signature color (lime). The live choice comes from useAccent(). */
  accent: '#CDF56A',
  /** Text/icons that sit ON the signature color: always the ink. */
  onAccent: INK,
  /** Text/icons that sit on an ink-filled button or card. */
  onInk: '#FFFFFF',
  /** Encryption: green is reserved for it. */
  encryptedBg: '#E3F6EE',
  encrypted: '#0F8A5F',
  success: '#0F8A5F',
  /** Permanent deletion / destructive rows: red is reserved for it. */
  danger: '#E5484D',
  /** Soft ink washes for pressed / quiet fills. */
  wash: 'rgba(11,27,58,0.04)',
  washPressed: 'rgba(11,27,58,0.10)',
  scrim: 'rgba(11,27,58,0.45)',
  sheetBackdrop: 'rgba(11,27,58,0.40)',
  disabled: '#C5CCDA',
} as const;

/** The dark palette of the PLAYER (the video needs a dark stage). Feed
 * overlays read these instead of `colors`. */
export const playerColors = {
  background: '#07070C',
  surface: '#101017',
  elevated: '#181822',
  raised: '#20202C',
  border: '#262633',
  borderStrong: '#333341',
  text: '#FFFFFF',
  textSecondary: '#C9CCD8',
  textTertiary: '#8F93A3',
  accent: '#CDF56A',
  onAccent: INK,
  onInk: '#FFFFFF',
  success: '#34D399',
  danger: '#FF6B7F',
  scrim: 'rgba(0,0,0,0.60)',
  sheetBackdrop: 'rgba(0,0,0,0.55)',
  disabled: '#55555B',
} as const;

/** Tints that sit over photos/videos (thumbnails, selection rings, badges).
 * They stay dark/white-on-media whatever the page color is. */
export const overlay = {
  dim: 'rgba(0,0,0,0.25)',
  dimStrong: 'rgba(0,0,0,0.55)',
  viewer: 'rgba(0,0,0,0.97)',
  ring: 'rgba(255,255,255,0.85)',
  ringSoft: 'rgba(255,255,255,0.25)',
  white: '#FFFFFF',
  /** White glass round buttons over the dark player. */
  glass: 'rgba(255,255,255,0.18)',
  glassBorder: 'rgba(255,255,255,0.28)',
  shadowText: 'rgba(0,0,0,0.9)',
} as const;

/** Brand: a flat ink. (The old violet/pink/amber gradient is gone; the
 * constant stays so the few gradient call sites keep one source.) */
export const brandGradient = [INK, '#15305E'] as const;

/** The color every ACTIVE/SELECTED control wears when it is not the
 * signature color: switch tracks, confirm keys, primary CTAs. */
export const brandViolet = INK;

/** Quiet per-section tints for icon chips. Deep enough to read on white. */
export const tints = {
  cyan: '#0E8FA8',
  violet: '#5B44C4',
  green: '#0F8A5F',
  amber: '#A8680F',
  blue: '#2F6FD6',
  pink: '#C23C86',
  red: '#E5484D',
} as const;

/** 4pt grid. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** v6.2 — the radius ladder grew a step: cards 20, sheets 24, tiles 16. */
export const radius = {
  card: 22,
  sheet: 26,
  tile: 16,
  pill: 999,
} as const;

export const fonts = {
  regular: 'AppFont_Regular',
  semiBold: 'AppFont_SemiBold',
  bold: 'AppFont_Bold',
} as const;

/** v6.2 — the type scale: bigger titles, a clearer hierarchy. */
export const fontSizes = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 17,
  xl: 22,
  title: 26,
} as const;

/** Minimum touch target in dp. */
export const hitTarget = 48;

/** v6.2 — the signature soft shadow for floating surfaces (tab bar, tiles,
 * hero cards). ShadowColor needs the #rrggbb form on Android. */
export const softShadow = {
  shadowColor: INK,
  shadowOffset: { width: 0, height: 10 },
  shadowOpacity: 0.07,
  shadowRadius: 28,
  elevation: 4,
} as const;

/** Overlay fill helper (RN 0.88 types dropped absoluteFillObject). */
export const absoluteFill = {
  position: 'absolute' as const,
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
} as const;

export const feedLayout = {
  progressBarHeight: 3,
  progressBarHeightActive: 12,
  sideColumnGap: 20,
  /** v3.2 — 3→2: the active player + ONE preloaded neighbor. Three
   *  simultaneous ExoPlayer instances competing for decoder slots caused
   * stutter on high-bitrate videos and memory pressure on low-RAM devices
   * (the crash reports); two keeps instant-next-start while halving the
   * decoder/heap footprint. */
  maxMountedPlayers: 2,
  tapDoubleWindowMs: 220,
  /** v2.1: space reserved at the bottom of a feed item for the progress bar. */
  bottomBarClearance: 40,
  /** v2.3.2: the info block's bottom edge — a short hop above the progress
   *  bar (bar padding 8 + bar height ~3 + small gap), replacing the old
   *  bottomBarClearance+12 which left a visibly large gap.
   *  v6.8 — 20 → 30: the progress bar moved down (its wrap now clears the
   *  docked tab bar by 14dp), so the chips + filename need the same lift to
   *  keep a comfortable band between the caption block and the bar. */
  infoBottomInset: 30,
  /** v2.1: width of the side action column (labels need room). */
  actionsWidth: 64,
  /** v2.2: label box width — wider than the 64dp column so long labels
   *  ("إخفاء الواجهة") stay on ONE line, centered under their icon. */
  actionsLabelWidth: 128,
  /** v2.2: the folder chip has 4dp vertical padding — the rail's last label
   *  baseline meets the chip TEXT when shifted up by this fudge. */
  chipBaselineFudge: 4,
} as const;

/** Signature color presets — the ONLY values accentColor may take. */
export const ACCENT_PRESETS = [
  '#CDF56A', // lime (default)
  '#8FE6F5', // cyan
  '#FFC9A3', // peach
] as const;

/** hex (#RRGGBB) -> rgba(r, g, b, a). Falls back to the input on a bad hex. */
export function withAlpha(hex: string, a: number): string {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) {
    return hex;
  }
  const n = Number.parseInt(match[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const luminance = ([r, g, b]: [number, number, number]): number => {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

/**
 * The accent as TEXT on a light surface. The presets are light (peach, cyan,
 * lime), so raw accent text washes out on white. This mixes the accent toward
 * the navy ink until it reaches 4.5:1 against white; dark accents come back
 * unchanged.
 */
export function accentInk(accent: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(accent)) return INK;
  const base = hexToRgb(accent);
  const ink = hexToRgb(INK);
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = base.map((v, i) => Math.round(v + (ink[i] - v) * t)) as [number, number, number];
    if (1.05 / (luminance(c) + 0.05) >= 4.5) {
      return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return INK;
}

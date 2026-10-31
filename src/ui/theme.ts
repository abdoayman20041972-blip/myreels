/**
 * Design tokens — dark theme only (plan 6.1).
 */
export const colors = {
  background: '#000000',
  surface: '#121214',
  elevated: '#1C1C1F',
  border: '#2A2A2E',
  text: '#FFFFFF',
  textSecondary: '#A1A1AA',
  accent: '#FF3B5C',
  success: '#34D399',
  scrim: 'rgba(0,0,0,0.60)',
  sheetBackdrop: 'rgba(0,0,0,0.55)',
  disabled: '#55555B',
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

export const radius = {
  card: 12,
  sheet: 20,
  pill: 999,
} as const;

export const fonts = {
  regular: 'Cairo_400Regular',
  semiBold: 'Cairo_600SemiBold',
  bold: 'Cairo_700Bold',
} as const;

export const fontSizes = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 17,
  xl: 21,
  title: 24,
} as const;

/** Minimum touch target in dp. */
export const hitTarget = 48;

/** Default icon size in the feed side column / top bar. */
export const iconSize = 30;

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
   *  bottomBarClearance+12 which left a visibly large gap. */
  infoBottomInset: 20,
  /** v2.1: width of the side action column (labels need room). */
  actionsWidth: 64,
  /** v2.2: label box width — wider than the 64dp column so long labels
   *  ("إخفاء الواجهة") stay on ONE line, centered under their icon. */
  actionsLabelWidth: 128,
  /** v2.2: the folder chip has 4dp vertical padding — the rail's last label
   *  baseline meets the chip TEXT when shifted up by this fudge. */
  chipBaselineFudge: 4,
} as const;

/** v2.1 accent presets — the ONLY values accentColor may take. */
export const ACCENT_PRESETS = [
  '#FF3B5C', // red (default)
  '#A855F7', // purple
  '#3B82F6', // blue
  '#10B981', // green
  '#F59E0B', // amber
  '#EC4899', // pink
] as const;

export type AccentPreset = (typeof ACCENT_PRESETS)[number];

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

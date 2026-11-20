/**
 * Design tokens — dark theme only (plan 6.1).
 *
 * v6.2 — the RADICAL redesign pass. v6.1 softened colors and called it a
 * redesign; the user was right to push back. This time the STRUCTURE moved:
 * a layered surface ladder (bg → surface → raised → overlay), 20-24dp card
 * radii, tinted icon chips, the brand gradient, and floating/elevated
 * components (tab bar, tiles, hero) replace the flat single-card look.
 */
export const colors = {
  background: '#07070C',
  surface: '#101017',
  elevated: '#181822',
  raised: '#20202C',
  border: '#262633',
  borderStrong: '#333341',
  text: '#FFFFFF',
  textSecondary: '#9B9BA6',
  textTertiary: '#6B6B77',
  accent: '#FF3B5C',
  success: '#34D399',
  /** Deep-audit P2-6 — the ONE semantic warning-red for destructive rows,
   *  error text/borders and failed states. Five different reds used to be
   *  scattered across the components (#FF5C5C, #FF6B7F, #FF3B5C-error,
   *  #F87171, tints.red); they are all THIS token now. Deliberately NOT
   *  colors.accent: the accent is the user's CUSTOMIZATION axis and must
   *  stay independent of danger semantics. */
  danger: '#FF6B7F',
  scrim: 'rgba(0,0,0,0.60)',
  sheetBackdrop: 'rgba(0,0,0,0.55)',
  disabled: '#55555B',
} as const;

/** v6.2 — the BRAND gradient (violet → pink → amber) used on the hero band,
 * tiles, the lock mark and primary CTAs. `as const` keeps it tuple-typed
 * for LinearGradient. */
export const brandGradient = ['#8B5CF6', '#EC4899', '#F59E0B'] as const;

/** v6.7 — the PRIMARY brand violet (the brand gradient's head): the ONE
 * color every ACTIVE/SELECTED state wears — switch tracks, confirm keys and
 * the primary CTAs (التالي / إنشاء / تأكيد). Before this token each row
 * tinted its own switch and every CTA defaulted to the red accent, so "on"
 * never read as one color. The user's ACCENT choice (hearts, focus rings)
 * is a separate axis and keeps using useAccent(). */
export const brandViolet = '#8B5CF6';

/** v6.2 — per-section tints (iOS-settings style): settings groups, stat
 * cards and the stats screen each own a hue so the app stops being a wall
 * of one accent color. Values are hex so withAlpha() can tint with them. */
export const tints = {
  cyan: '#22D3EE',
  violet: '#A78BFA',
  green: '#34D399',
  amber: '#FBBF24',
  blue: '#60A5FA',
  pink: '#F472B6',
  red: '#F87171',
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
  card: 20,
  sheet: 24,
  tile: 16,
  pill: 999,
} as const;

export const fonts = {
  regular: 'Cairo_400Regular',
  semiBold: 'Cairo_600SemiBold',
  bold: 'Cairo_700Bold',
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
  shadowColor: '#000000',
  shadowOffset: { width: 0, height: 8 },
  shadowOpacity: 0.35,
  shadowRadius: 16,
  elevation: 12,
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

/** v2.1 accent presets — the ONLY values accentColor may take. */
export const ACCENT_PRESETS = [
  '#FF3B5C', // red (default)
  '#A855F7', // purple
  '#3B82F6', // blue
  '#10B981', // green
  '#F59E0B', // amber
  '#EC4899', // pink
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

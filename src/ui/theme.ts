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
  maxMountedPlayers: 3,
  tapDoubleWindowMs: 220,
} as const;

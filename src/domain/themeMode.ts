/** Theme preference: a fixed light/dark choice or follow the phone. */
export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemeScheme = 'light' | 'dark';

export const THEME_MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];

export function parseThemeMode(raw: string | null | undefined): ThemeMode {
  const v = (raw ?? '').trim();
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'light';
}

/** The palette to use: an explicit choice wins, "system" follows the phone
 *  (and falls back to light when the phone does not say). */
export function resolveScheme(mode: ThemeMode, system: string | null | undefined): ThemeScheme {
  if (mode === 'dark') {
    return 'dark';
  }
  if (mode === 'light') {
    return 'light';
  }
  return system === 'dark' ? 'dark' : 'light';
}

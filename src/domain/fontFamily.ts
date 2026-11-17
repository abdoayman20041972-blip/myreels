/**
 * v6.4 — the app's selectable font families (PURE).
 *
 * The actual file mapping / loading lives in services/appFonts.ts (it needs
 * the ttf assets); this module keeps the id list pure so the settings store
 * and tests can validate values without importing asset modules.
 */
export const FONT_FAMILY_IDS = ['cairo', 'tajawal', 'almarai', 'readex'] as const;
export type FontFamilyId = (typeof FONT_FAMILY_IDS)[number];

export function isFontFamilyId(value: string | null | undefined): value is FontFamilyId {
  return value != null && (FONT_FAMILY_IDS as readonly string[]).includes(value);
}

/** Parses a stored row into a valid id (unknown → the Cairo default). */
export function parseFontFamilyId(raw: string | null): FontFamilyId {
  return isFontFamilyId(raw) ? raw : 'cairo';
}

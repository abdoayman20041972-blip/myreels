/**
 * v6.4 — font family id parsing (PURE): the stored settings row must never
 * crash the app — an unknown value falls back to Cairo.
 */
import { FONT_FAMILY_IDS, isFontFamilyId, parseFontFamilyId } from '../domain/fontFamily';

describe('fontFamily ids (v6.4)', () => {
  it('offers exactly the four bundled families', () => {
    expect(FONT_FAMILY_IDS).toEqual(['cairo', 'tajawal', 'almarai', 'readex']);
  });

  it('isFontFamilyId accepts only the known ids', () => {
    for (const id of FONT_FAMILY_IDS) {
      expect(isFontFamilyId(id)).toBe(true);
    }
    expect(isFontFamilyId('comic-sans')).toBe(false);
    expect(isFontFamilyId(null)).toBe(false);
    expect(isFontFamilyId(undefined)).toBe(false);
  });

  it('parseFontFamilyId passes valid rows through', () => {
    expect(parseFontFamilyId('cairo')).toBe('cairo');
    expect(parseFontFamilyId('tajawal')).toBe('tajawal');
    expect(parseFontFamilyId('almarai')).toBe('almarai');
    expect(parseFontFamilyId('readex')).toBe('readex');
  });

  it('parseFontFamilyId falls back to cairo for unknown/missing rows', () => {
    expect(parseFontFamilyId('helvetica')).toBe('cairo');
    expect(parseFontFamilyId(null)).toBe('cairo');
    expect(parseFontFamilyId('')).toBe('cairo');
  });
});

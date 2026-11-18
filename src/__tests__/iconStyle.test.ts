/**
 * v6.4 — icon style customization (PURE logic).
 *
 * The app's icons flow through <Icon>, which remaps every name through
 * mapIconName(name, settings.iconStyle). 'default' must be a strict identity
 * (existing installs see zero change), and the other styles must be
 * idempotent (strip-then-apply, so a remap of a remap is stable).
 */
import {
  ICON_CHIP_STYLE_IDS,
  ICON_SIZE_SCALE_IDS,
  ICON_SIZE_SCALES,
  iconChipGlyphCap,
  iconChipGlyphSize,
  iconChipRadius,
  isIconChipStyleId,
  mapIconName,
  parseIconChipStyleId,
  parseIconSizeScaleId,
  scaleIconSize,
  ICON_STYLE_IDS,
  isIconStyleId,
} from '../domain/iconStyle';

describe('mapIconName (v6.4)', () => {
  it("'default' is the identity — the designed mix stays untouched", () => {
    expect(mapIconName('play', 'default')).toBe('play');
    expect(mapIconName('backspace-outline', 'default')).toBe('backspace-outline');
    expect(mapIconName('chevron-back', 'default')).toBe('chevron-back');
  });

  it("'outline' appends -outline to every name (stripping other variants first)", () => {
    expect(mapIconName('play', 'outline')).toBe('play-outline');
    expect(mapIconName('backspace-outline', 'outline')).toBe('backspace-outline'); // idempotent
    expect(mapIconName('close-sharp', 'outline')).toBe('close-outline');
  });

  it("'filled' strips the variant suffix", () => {
    expect(mapIconName('backspace-outline', 'filled')).toBe('backspace');
    expect(mapIconName('close-sharp', 'filled')).toBe('close');
    expect(mapIconName('play', 'filled')).toBe('play'); // already filled
  });

  it("'sharp' appends -sharp to every name", () => {
    expect(mapIconName('play', 'sharp')).toBe('play-sharp');
    expect(mapIconName('lock-closed-outline', 'sharp')).toBe('lock-closed-sharp');
    expect(mapIconName('close-sharp', 'sharp')).toBe('close-sharp'); // idempotent
  });

  it('names that merely END in the suffixes are not mangled (suffix IS the variant)', () => {
    // A base name cannot end in -outline/-sharp in Ionicons; but a name like
    // 'flash-sharp' strips to 'flash' and re-applies cleanly under any style.
    expect(mapIconName('flash-sharp', 'outline')).toBe('flash-outline');
    expect(mapIconName('flash-sharp', 'filled')).toBe('flash');
  });

  it('an empty/edge name passes through untouched', () => {
    expect(mapIconName('', 'outline')).toBe('');
  });
});

describe('isIconStyleId (v6.4)', () => {
  it('accepts exactly the four style ids', () => {
    for (const id of ICON_STYLE_IDS) {
      expect(isIconStyleId(id)).toBe(true);
    }
    expect(ICON_STYLE_IDS).toEqual(['default', 'outline', 'filled', 'sharp']);
  });

  it('rejects anything else (stored-row safety)', () => {
    expect(isIconStyleId('bold')).toBe(false);
    expect(isIconStyleId(null)).toBe(false);
    expect(isIconStyleId(undefined)).toBe(false);
    expect(isIconStyleId('')).toBe(false);
  });
});

/* ── v6.5 — icon customization, round two ────────────────────────────── */


describe('icon size scale (v6.5)', () => {
  it('offers small/normal/large with sensible multipliers', () => {
    expect(ICON_SIZE_SCALE_IDS).toEqual(['small', 'normal', 'large']);
    expect(ICON_SIZE_SCALES.normal).toBe(1);
    expect(ICON_SIZE_SCALES.small).toBeLessThan(1);
    expect(ICON_SIZE_SCALES.large).toBeGreaterThan(1);
  });

  it('parses stored rows; unknown → normal', () => {
    expect(parseIconSizeScaleId('large')).toBe('large');
    expect(parseIconSizeScaleId('huge')).toBe('normal');
    expect(parseIconSizeScaleId(null)).toBe('normal');
  });

  it('scales sizes and never drops below the legibility floor', () => {
    expect(scaleIconSize(20, 'normal')).toBe(20);
    expect(scaleIconSize(20, 'large')).toBe(23);
    expect(scaleIconSize(20, 'small')).toBe(17);
    expect(scaleIconSize(4, 'small')).toBe(8);
  });
});

describe('icon chip style (v6.5)', () => {
  it('accepts exactly the three chip styles', () => {
    for (const id of ICON_CHIP_STYLE_IDS) {
      expect(isIconChipStyleId(id)).toBe(true);
    }
    expect(isIconChipStyleId('blob')).toBe(false);
    expect(parseIconChipStyleId('circle')).toBe('circle');
    expect(parseIconChipStyleId(null)).toBe('rounded');
  });

  it('the geometry: circle is half-side, square is 6dp, rounded is 32%', () => {
    expect(iconChipRadius(44, 'circle')).toBe(22);
    expect(iconChipRadius(44, 'square')).toBe(6);
    expect(iconChipRadius(44, 'rounded')).toBeCloseTo(14.08);
    // tiny sides clamp below their half
    expect(iconChipRadius(8, 'square')).toBe(4);
    expect(iconChipRadius(0, 'circle')).toBe(0);
  });
});

/* ── v6.8.2 — glyph-in-chip FIT ─────────────────────────────────────── */

describe('chip glyph cap (v6.8.2)', () => {
  it('caps a glyph at ~60% of the chip side (rounded)', () => {
    expect(iconChipGlyphCap(34)).toBe(20);
    expect(iconChipGlyphCap(38)).toBe(23);
    expect(iconChipGlyphCap(40)).toBe(24);
    expect(iconChipGlyphCap(42)).toBe(25);
    expect(iconChipGlyphCap(44)).toBe(26);
    expect(iconChipGlyphCap(46)).toBe(28);
    expect(iconChipGlyphCap(48)).toBe(29);
  });

  it('never falls below the 8dp legibility floor', () => {
    expect(iconChipGlyphCap(0)).toBe(8);
    expect(iconChipGlyphCap(10)).toBe(8);
  });

  it('every chip call-site stays inside its box at every icon scale', () => {
    // (base glyph size, chip side) for every <IconChip> the app renders:
    // settings tiles + preview strip / sub-page headers / SettingRow /
    // FolderCard / «مجلداتي» rows / folder headers + hidden lock /
    // icon-picker cells + comments send / vault file rows.
    const callSites: readonly (readonly [number, number])[] = [
      [23, 44],
      [24, 46],
      [20, 40],
      [22, 42],
      [18, 34],
      [20, 38],
      [22, 48],
      [22, 44],
    ];
    for (const [size, side] of callSites) {
      for (const scale of ICON_SIZE_SCALE_IDS) {
        const glyph = iconChipGlyphSize(size, side, scale);
        expect(glyph).toBeLessThanOrEqual(iconChipGlyphCap(side));
        expect(glyph).toBeGreaterThan(0);
        // "~60%": rounding may add at most half a point of ratio.
        expect(glyph / side).toBeLessThanOrEqual(0.61);
      }
    }
  });

  it('the cap only bites at the large scale — the designed sizes stand', () => {
    // At small/normal the scaled glyph is always well under 60% of every
    // chip side, so the cap is a no-op and the v6.5 design is unchanged.
    expect(iconChipGlyphSize(23, 44, 'normal')).toBe(23);
    expect(iconChipGlyphSize(23, 44, 'small')).toBe(scaleIconSize(23, 'small'));
    // At «كبير» the 23dp tile glyph scales to 26 — exactly the 44dp chip's
    // 60% cap, so it still fits instead of crowding the box.
    expect(iconChipGlyphSize(23, 44, 'large')).toBe(26);
  });
});

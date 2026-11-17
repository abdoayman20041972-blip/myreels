/**
 * v6.4 — icon style customization (PURE logic).
 *
 * The app's icons flow through <Icon>, which remaps every name through
 * mapIconName(name, settings.iconStyle). 'default' must be a strict identity
 * (existing installs see zero change), and the other styles must be
 * idempotent (strip-then-apply, so a remap of a remap is stable).
 */
import { ICON_STYLE_IDS, isIconStyleId, mapIconName } from '../domain/iconStyle';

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

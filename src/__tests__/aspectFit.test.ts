import {
  applyRotation,
  clampTranslation,
  clampZoom,
  decideResizeMode,
  focusTranslation,
  isLandscape,
} from '../domain/aspectFit';

describe('aspectFit.decideResizeMode', () => {
  it('portrait 9:16 in a tall container -> cover', () => {
    // container aspect 0.5625, video aspect 0.5625 -> within 15% -> cover
    expect(decideResizeMode(1080, 1920, 1080, 1920)).toBe('cover');
  });

  it('16:9 landscape video in a tall container -> contain', () => {
    expect(decideResizeMode(1920, 1080, 1080, 1920)).toBe('contain');
  });

  it('square video in a tall container -> contain', () => {
    expect(decideResizeMode(1000, 1000, 1080, 1920)).toBe('contain');
  });

  it('slightly different portrait aspect still uses cover (15% tolerance)', () => {
    // 4:5 video (0.8) vs 9:16 container (0.5625) -> way off -> contain
    expect(decideResizeMode(800, 1000, 1080, 1920)).toBe('contain');
    // 9:17.5 (0.514) vs 9:16 (0.5625): |0.514-0.5625| = 0.048 < 0.084 -> cover
    expect(decideResizeMode(1080, 2100, 1080, 1920)).toBe('cover');
  });

  it('rotated metadata (90) swaps dimensions', () => {
    // A 1920x1080 file recorded with rotation 90 is effectively portrait.
    expect(decideResizeMode(1920, 1080, 1080, 1920, 90)).toBe('cover');
    expect(applyRotation(1920, 1080, 270)).toEqual({ width: 1080, height: 1920 });
  });

  it('degenerate sizes fall back to cover', () => {
    expect(decideResizeMode(0, 0, 1080, 1920)).toBe('cover');
  });
});

describe('aspectFit.isLandscape', () => {
  it('width > height (rotation-aware)', () => {
    expect(isLandscape(1920, 1080)).toBe(true);
    expect(isLandscape(1080, 1920)).toBe(false);
    expect(isLandscape(1080, 1920, 90)).toBe(true);
  });
});

describe('aspectFit zoom clamping', () => {
  it('clamps zoom to [1, 4]', () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(2.5)).toBe(2.5);
    expect(clampZoom(10)).toBe(4);
    expect(clampZoom(NaN)).toBe(1);
  });

  it('clamps translation to the scaled bounds', () => {
    // zoom 2.5 over a 1080-wide video: limit = 1.5 * 1080 / 2 = 810
    expect(clampTranslation(2000, 810)).toBe(810);
    expect(clampTranslation(-2000, 810)).toBe(-810);
    expect(clampTranslation(100, 810)).toBe(100);
    expect(clampTranslation(100, 0)).toBe(0);
  });

  it('focus translation centers the tap point and clamps', () => {
    const { x, y } = focusTranslation(900, 1600, 1080, 1920, 2.5);
    expect(Math.abs(x)).toBeLessThanOrEqual(810);
    expect(Math.abs(y)).toBeLessThanOrEqual(1440);
  });
});

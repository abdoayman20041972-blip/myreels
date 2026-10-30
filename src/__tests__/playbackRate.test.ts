import {
  DEFAULT_SPEED_OPTIONS,
  effectivePlaybackRate,
  isDefaultSpeedOption,
} from '../domain/playbackRate';

/**
 * Phase 2: the global default speed only applies to videos the user has NOT
 * customized (playback_rate_custom = 0). A customized video keeps its own
 * rate even when the default changes later.
 */
describe('effectivePlaybackRate', () => {
  it('a customized video uses its own stored rate', () => {
    expect(effectivePlaybackRate(1.5, 1, 2)).toBe(1.5);
    expect(effectivePlaybackRate(0.75, 1, 1)).toBe(0.75);
  });

  it('a non-customized video follows the global default', () => {
    expect(effectivePlaybackRate(1, 0, 1.25)).toBe(1.25);
    expect(effectivePlaybackRate(1.5, 0, 2)).toBe(2); // stored rate ignored
  });

  it('default 1x with no customization is 1x (the pre-Phase-2 behavior)', () => {
    expect(effectivePlaybackRate(1, 0, 1)).toBe(1);
  });
});

describe('DEFAULT_SPEED_OPTIONS', () => {
  it('always includes 1x and is sorted ascending', () => {
    expect(DEFAULT_SPEED_OPTIONS).toContain(1);
    const values = [...DEFAULT_SPEED_OPTIONS];
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it('isDefaultSpeedOption accepts only selectable values', () => {
    expect(isDefaultSpeedOption(1)).toBe(true);
    expect(isDefaultSpeedOption(1.25)).toBe(true);
    expect(isDefaultSpeedOption(3)).toBe(false);
    expect(isDefaultSpeedOption(Number.NaN)).toBe(false);
  });
});

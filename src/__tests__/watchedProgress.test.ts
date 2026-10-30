import {
  PROGRESS_MAX_FRACTION,
  PROGRESS_MIN_FRACTION,
  watchedFraction,
} from '../domain/watchedProgress';

/**
 * Phase 5 — watched-progress bar on grid thumbnails. Mirrors the resume
 * policy's spirit: show real progress, hide noise (stray seconds) and
 * finished videos (>= 95%).
 */

const HOUR_MS = 60 * 60 * 1000;

describe('watchedFraction', () => {
  it('returns the fraction for meaningful progress', () => {
    expect(watchedFraction(HOUR_MS * 0.5, HOUR_MS)).toBeCloseTo(0.5);
    expect(watchedFraction(6_000, 10_000)).toBeCloseTo(0.6);
  });

  it('shows a bar starting at the minimum threshold', () => {
    expect(watchedFraction(HOUR_MS * PROGRESS_MIN_FRACTION, HOUR_MS)).toBeCloseTo(
      PROGRESS_MIN_FRACTION,
    );
  });

  it('hides noise: nothing watched or barely touched', () => {
    expect(watchedFraction(0, HOUR_MS)).toBeNull();
    expect(watchedFraction(HOUR_MS * 0.001, HOUR_MS)).toBeNull();
  });

  it('hides essentially-finished videos (>= 95%)', () => {
    expect(watchedFraction(HOUR_MS * PROGRESS_MAX_FRACTION, HOUR_MS)).toBeNull();
    expect(watchedFraction(HOUR_MS, HOUR_MS)).toBeNull();
  });

  it('never trusts bad metadata: zero/missing duration or watched time', () => {
    expect(watchedFraction(5_000, 0)).toBeNull();
    expect(watchedFraction(-1, HOUR_MS)).toBeNull();
    expect(watchedFraction(Number.NaN, HOUR_MS)).toBeNull();
    expect(watchedFraction(5_000, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('clamps watched-beyond-duration to 1 without crashing', () => {
    // Defensive: bad sync data must not produce a >100% width.
    expect(watchedFraction(HOUR_MS * 3, HOUR_MS)).toBeNull(); // >= 95% -> hidden anyway
  });
});

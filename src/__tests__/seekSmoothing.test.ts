import {
  SCRUB_SMOOTHING,
  scrubCommitDeltaMs,
  scrubToleranceSec,
  smoothScrubMs,
} from '../domain/seekGestures';

describe('scrub smoothing', () => {
  it('commit step scales with the duration, clamped 30..120 ms', () => {
    expect(scrubCommitDeltaMs(5_000)).toBe(30);
    expect(scrubCommitDeltaMs(30_000)).toBe(60);
    expect(scrubCommitDeltaMs(7_200_000)).toBe(120);
    expect(scrubCommitDeltaMs(NaN)).toBe(120);
  });
  it('eases toward the finger and settles exactly on it', () => {
    const a = smoothScrubMs(0, 1000);
    expect(a).toBeCloseTo(1000 * SCRUB_SMOOTHING);
    let v = 0;
    for (let i = 0; i < 40; i++) {
      v = smoothScrubMs(v, 1000);
    }
    expect(v).toBe(1000);
    expect(smoothScrubMs(990, 1000)).toBe(1000);
    expect(smoothScrubMs(5, NaN)).toBe(5);
  });
  it('preview tolerance 0.25..2 s', () => {
    expect(scrubToleranceSec(10_000)).toBe(0.25);
    expect(scrubToleranceSec(3_600_000)).toBe(2);
    expect(scrubToleranceSec(0)).toBe(0.5);
  });
});

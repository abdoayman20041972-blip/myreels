import {
  chooseIterations,
  needsRehash,
  KDF_MAX_ITERATIONS,
  KDF_MIN_ITERATIONS,
} from '../domain/kdfPolicy';

describe('chooseIterations', () => {
  it('a slow phone stays at the 20k floor (100k gave the endless spinner)', () => {
    expect(chooseIterations(40)).toBe(20_000); // 20k rounds = 800 ms
    expect(chooseIterations(120)).toBe(20_000); // slower than the budget allows: still the floor
  });
  it('a fast phone is capped at 600k', () => {
    expect(chooseIterations(0.5)).toBe(KDF_MAX_ITERATIONS);
    expect(chooseIterations(1)).toBe(600_000);
  });
  it('a mid phone gets what the budget affords, in steps of 5k', () => {
    expect(chooseIterations(5)).toBe(160_000); // 800 ms / 5 ms per 1k
    expect(chooseIterations(4.9) % 5_000).toBe(0);
  });
  it('an unusable measurement keeps the floor', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(chooseIterations(bad)).toBe(KDF_MIN_ITERATIONS);
    }
  });
});

describe('needsRehash hysteresis', () => {
  it('raises only a clearly lower count and lowers only a clearly heavier one', () => {
    expect(needsRehash(20_000, 160_000)).toBe(true);
    expect(needsRehash(150_000, 160_000)).toBe(false);
    expect(needsRehash(130_000, 160_000)).toBe(false);
    expect(needsRehash(100_000, 20_000)).toBe(true); // the old 100k rows on a weak phone
    expect(needsRehash(25_000, 20_000)).toBe(false);
    expect(needsRehash(20_000, 20_000)).toBe(false);
  });
  it('a bad stored count never triggers a rewrite', () => {
    expect(needsRehash(0, 100_000)).toBe(false);
    expect(needsRehash(NaN, 100_000)).toBe(false);
  });
});

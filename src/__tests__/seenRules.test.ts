import {
  accumulate,
  isCountableDelta,
  isSeen,
  stepWatch,
  threshold,
} from '../domain/seenRules';

describe('seenRules.threshold', () => {
  it('3 s video -> 80% = 2400 ms', () => {
    expect(threshold(3000)).toBe(2400);
  });

  it('10 s video -> 8 s (under the 10 s cap)', () => {
    expect(threshold(10000)).toBe(8000);
  });

  it('60 s video -> capped at 10 s', () => {
    expect(threshold(60000)).toBe(10000);
  });

  it('0 ms video -> minimum 1000 ms', () => {
    expect(threshold(0)).toBe(1000);
  });

  it('1 s video -> minimum 1000 ms', () => {
    expect(threshold(1000)).toBe(1000);
  });
});

describe('seenRules.isCountableDelta', () => {
  it('rejects negative deltas (seeks back)', () => {
    expect(isCountableDelta(-500)).toBe(false);
  });

  it('rejects deltas over 1500 ms (seeks forward)', () => {
    expect(isCountableDelta(1501)).toBe(false);
    expect(isCountableDelta(5000)).toBe(false);
  });

  it('accepts small positive deltas (normal playback, loops included)', () => {
    expect(isCountableDelta(1)).toBe(true);
    expect(isCountableDelta(500)).toBe(true);
    expect(isCountableDelta(1500)).toBe(true);
  });

  it('rejects NaN', () => {
    expect(isCountableDelta(NaN)).toBe(false);
  });
});

describe('seenRules.isSeen / accumulate', () => {
  it('10 s video seen exactly at 8 s watched', () => {
    expect(isSeen(7999, 10000)).toBe(false);
    expect(isSeen(8000, 10000)).toBe(true);
  });

  it('accumulate never goes negative and rounds', () => {
    expect(accumulate(100, -50)).toBe(50);
    expect(accumulate(0, 10.6)).toBe(11);
  });
});

describe('seenRules.stepWatch', () => {
  it('crosses the threshold exactly once', () => {
    const first = stepWatch(0, 5000, 6000, false); // threshold = 4800
    expect(first.crossedSeen).toBe(true);
    const second = stepWatch(first.watchedMs, 500, 6000, true);
    expect(second.crossedSeen).toBe(false); // already seen -> never re-crosses
  });

  it('does not cross before threshold', () => {
    const result = stepWatch(0, 1000, 6000, false);
    expect(result.crossedSeen).toBe(false);
    expect(result.watchedMs).toBe(1000);
  });
});

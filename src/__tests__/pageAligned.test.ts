import { isPageAligned } from '../domain/pageAligned';

describe('isPageAligned', () => {
  it('isPageAligned is true only on a page boundary', () => {
    expect(isPageAligned(0, 640)).toBe(true);
    expect(isPageAligned(1280, 640)).toBe(true);
    expect(isPageAligned(300, 640)).toBe(false);
    expect(isPageAligned(10, 0)).toBe(false);
  });
});

import { swipeProgress, SWIPE_COMMIT_FRACTION, SWIPE_RELEASE_FRACTION } from '../domain/pageAligned';

describe('swipeProgress', () => {
  it('is the distance from the start page as a fraction of a page, both directions', () => {
    expect(swipeProgress(0, 0, 640)).toBe(0);
    expect(swipeProgress(160, 0, 640)).toBeCloseTo(0.25);
    expect(swipeProgress(480, 1, 640)).toBeCloseTo(0.25);
    expect(swipeProgress(-64, 0, 640)).toBeCloseTo(0.1);
    expect(swipeProgress(100, 0, 0)).toBe(0);
  });
  it('the release line sits under the commit line', () => {
    expect(SWIPE_RELEASE_FRACTION).toBeLessThan(SWIPE_COMMIT_FRACTION);
  });
});

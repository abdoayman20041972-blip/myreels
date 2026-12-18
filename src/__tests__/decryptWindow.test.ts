import { DEFAULT_WINDOW_AFTER, DEFAULT_WINDOW_BEFORE, windowIndices } from '../domain/decryptWindow';

/**
 * 8.3.2 — the window is a SETTING: one, two or three videos on each side of the
 * current one, with one as the default. These tests pin the default (which is
 * derived from domain/playbackCache, so there is only one source of truth) and
 * the three presets the settings screen offers.
 */
describe('windowIndices', () => {
  it('the default is one video on each side of the current one', () => {
    expect([DEFAULT_WINDOW_BEFORE, DEFAULT_WINDOW_AFTER]).toEqual([1, 1]);
    expect(windowIndices(10, 5)).toEqual([5, 6, 4]);
    expect(windowIndices(10, 9)).toEqual([9, 8]); // nothing after the last one
    expect(windowIndices(10, 0)).toEqual([0, 1]);
  });
  it('the old 2/2 width still works when asked for explicitly', () => {
    expect(windowIndices(10, 5, { before: 2, after: 2 })).toEqual([5, 6, 4, 7, 3]);
    expect(windowIndices(10, 0, { before: 2, after: 2 })).toEqual([0, 1, 2]);
    expect(windowIndices(10, 9, { before: 2, after: 2 })).toEqual([9, 8, 7]);
    expect(windowIndices(2, 1, { before: 2, after: 2 })).toEqual([1, 0]);
  });
  it('0/0 keeps only the current video («أقل مساحة»)', () => {
    expect(windowIndices(10, 5, { before: 0, after: 0 })).toEqual([5]);
  });
  it('1/1 is previous + current + next («سريع»)', () => {
    expect(windowIndices(10, 5, { before: 1, after: 1 })).toEqual([5, 6, 4]);
    expect(windowIndices(10, 0, { before: 1, after: 1 })).toEqual([0, 1]);
  });
  it('partial bounds fall back to the defaults', () => {
    expect(windowIndices(10, 5, { after: 0 })).toEqual([5, 4]);
    // before=2 with the default after=1: current, next, then two behind.
    expect(windowIndices(10, 5, { before: 2 })).toEqual([5, 6, 4, 3]);
  });
  it('three per side is the widest the screen offers', () => {
    expect(windowIndices(10, 5, { before: 3, after: 3 })).toEqual([5, 6, 4, 7, 3, 8, 2]);
    expect(windowIndices(4, 1, { before: 3, after: 3 })).toEqual([1, 2, 0, 3]);
  });
  it('is empty for an empty or out-of-range queue', () => {
    expect(windowIndices(0, 0)).toEqual([]);
    expect(windowIndices(3, 7)).toEqual([]);
  });
});

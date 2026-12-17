import { DEFAULT_WINDOW_AFTER, DEFAULT_WINDOW_BEFORE, windowIndices } from '../domain/decryptWindow';

/**
 * 8.3.0 — the window is a SETTING now, and its default narrowed from 2/2 to
 * 0/1 (the current video plus the next one). These tests pin both the default
 * and the three presets the settings screen offers.
 */
describe('windowIndices', () => {
  it('the 8.3.0 default is the current video plus the next one', () => {
    expect([DEFAULT_WINDOW_BEFORE, DEFAULT_WINDOW_AFTER]).toEqual([0, 1]);
    expect(windowIndices(10, 5)).toEqual([5, 6]);
    expect(windowIndices(10, 9)).toEqual([9]); // nothing after the last one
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
    expect(windowIndices(10, 5, { after: 0 })).toEqual([5]);
    // before=2 with the default after=1: current, next, then two behind.
    expect(windowIndices(10, 5, { before: 2 })).toEqual([5, 6, 4, 3]);
  });
  it('is empty for an empty or out-of-range queue', () => {
    expect(windowIndices(0, 0)).toEqual([]);
    expect(windowIndices(3, 7)).toEqual([]);
  });
});

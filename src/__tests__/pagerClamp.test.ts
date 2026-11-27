import { clampPageIndex } from '../domain/pagerClamp';

describe('clampPageIndex', () => {
  it('limits a fling to one page either way', () => {
    expect(clampPageIndex(3, 6, 10)).toBe(4);
    expect(clampPageIndex(3, 0, 10)).toBe(2);
    expect(clampPageIndex(3, 4, 10)).toBe(4);
    expect(clampPageIndex(3, 3, 10)).toBe(3);
  });
  it('respects the ends', () => {
    expect(clampPageIndex(0, -1, 10)).toBe(0);
    expect(clampPageIndex(10, 12, 10)).toBe(10);
  });
});

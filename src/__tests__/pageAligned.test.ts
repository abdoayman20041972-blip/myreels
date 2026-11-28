import { isPageAligned } from '../domain/pageAligned';

describe('isPageAligned', () => {
  it('isPageAligned is true only on a page boundary', () => {
    expect(isPageAligned(0, 640)).toBe(true);
    expect(isPageAligned(1280, 640)).toBe(true);
    expect(isPageAligned(300, 640)).toBe(false);
    expect(isPageAligned(10, 0)).toBe(false);
  });
});

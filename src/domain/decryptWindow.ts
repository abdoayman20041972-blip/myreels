/**
 * Decrypt window: which neighbours of the current video keep a decrypted
 * temp copy. PURE. The order is the decrypt priority: the current video
 * first, then the next one (the likeliest swipe), the previous one, and so on.
 */
export const WINDOW_BEFORE = 2;
export const WINDOW_AFTER = 2;

export function windowIndices(
  length: number,
  activeIndex: number,
  before: number = WINDOW_BEFORE,
  after: number = WINDOW_AFTER,
): number[] {
  if (length <= 0 || activeIndex < 0 || activeIndex >= length) {
    return [];
  }
  const out = [activeIndex];
  const reach = Math.max(before, after);
  for (let d = 1; d <= reach; d += 1) {
    if (d <= after && activeIndex + d < length) {
      out.push(activeIndex + d);
    }
    if (d <= before && activeIndex - d >= 0) {
      out.push(activeIndex - d);
    }
  }
  return out;
}

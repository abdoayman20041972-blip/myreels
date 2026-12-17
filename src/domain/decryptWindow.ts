import { PLAYBACK_CACHE_DEFAULTS, type PlaybackWindowBounds } from './playbackCache';

/**
 * Decrypt window: which neighbours of the current video keep a decrypted
 * temp copy. PURE. The order is the decrypt priority: the current video
 * first, then the next one (the likeliest swipe), the previous one, and so on.
 *
 * 8.3.0 — the defaults are the CURRENT video plus the NEXT one (0/1). The old
 * 2-before/2-after window decrypted five videos at once and is what filled
 * `cache/myreels-play/`; the width is a setting now (domain/playbackCache), and
 * these two constants are only its fallback.
 */
export const DEFAULT_WINDOW_BEFORE = PLAYBACK_CACHE_DEFAULTS.before;
export const DEFAULT_WINDOW_AFTER = PLAYBACK_CACHE_DEFAULTS.after;

export function windowIndices(
  length: number,
  activeIndex: number,
  bounds: Partial<PlaybackWindowBounds> = {},
): number[] {
  const before = Math.max(0, bounds.before ?? DEFAULT_WINDOW_BEFORE);
  const after = Math.max(0, bounds.after ?? DEFAULT_WINDOW_AFTER);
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

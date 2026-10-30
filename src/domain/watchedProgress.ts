/**
 * Watched-progress fraction for grid thumbnails (Phase 5) — PURE logic.
 *
 * Phase 4 made long videos resume from watched_ms; the grid had no way to
 * SHOW that state, so a half-watched movie looked exactly like a fresh one.
 * This function turns the stored position into the width of a thin accent
 * bar under the thumbnail.
 *
 * Gates mirror the resume policy's spirit:
 *  - no/zero/negative duration or watched time -> null (nothing to show;
 *    gallery metadata for some codecs is 0 and must never render a bar),
 *  - < 2% watched -> null (a stray second from an accidental swipe is
 *    noise, not progress),
 *  - >= 95% watched -> null (essentially finished; the video either is or
 *    is about to be marked seen — a full-width bar adds nothing),
 *  - anything else -> the clamped fraction in (0, 1).
 *
 * Pure function: fully unit-testable.
 */

/** Below this fraction the bar is noise. */
export const PROGRESS_MIN_FRACTION = 0.02;

/** At/after this fraction the video counts as finished — no bar. */
export const PROGRESS_MAX_FRACTION = 0.95;

/**
 * The fraction (0..1) of a video that was watched, or null when a progress
 * bar should not be drawn at all.
 */
export function watchedFraction(watchedMs: number, durationMs: number): number | null {
  if (!Number.isFinite(watchedMs) || !Number.isFinite(durationMs)) {
    return null;
  }
  if (durationMs <= 0 || watchedMs <= 0) {
    return null;
  }
  const fraction = watchedMs / durationMs;
  if (fraction < PROGRESS_MIN_FRACTION || fraction >= PROGRESS_MAX_FRACTION) {
    return null;
  }
  return Math.min(fraction, 1);
}

/**
 * Resume-from-position policy for long videos (Phase 4).
 *
 * My Reels started as a short-form reels player where every video restarts
 * at 0 — correct for clips, painful for movies/episodes stored in the
 * gallery. The watch tracker already persists watched_ms, so the only
 * missing piece is deciding WHEN a stored position is worth jumping to.
 *
 * The gates are deliberately conservative so short-form behavior is
 * completely unchanged:
 *  - only LONG videos (>= 90s) ever resume,
 *  - only MEANINGFUL progress (>= 15s) resumes — a stray second from an
 *    accidental swipe must not skip the intro,
 *  - videos that are essentially finished (>= 95% or marked seen) restart,
 *  - a fresh or missing duration disables resume (never trust a 0).
 *
 * Pure function: no player, no store — fully unit-testable.
 */

/** Shorter than this is "clips territory" — always start over. */
export const RESUME_MIN_DURATION_MS = 90_000;

/** Less watched than this is noise, not progress. */
export const RESUME_MIN_WATCHED_MS = 15_000;

/** At/after this fraction the video counts as finished — restart. */
export const RESUME_MAX_FRACTION = 0.95;

/**
 * Returns the position (ms) a long, partially-watched video should start
 * at, or null when it should start from the beginning.
 */
export function resumePositionMs(
  watchedMs: number,
  durationMs: number,
  isSeen: boolean,
): number | null {
  if (isSeen) {
    return null;
  }
  if (!Number.isFinite(watchedMs) || !Number.isFinite(durationMs)) {
    return null;
  }
  if (durationMs < RESUME_MIN_DURATION_MS) {
    return null;
  }
  if (watchedMs < RESUME_MIN_WATCHED_MS) {
    return null;
  }
  if (watchedMs >= durationMs * RESUME_MAX_FRACTION) {
    return null;
  }
  if (watchedMs >= durationMs) {
    return null; // defensive: watched beyond duration (bad data) — restart
  }
  return watchedMs;
}

/**
 * Seen rule (plan 5.4) — PURE logic, no React/Expo imports.
 *
 * A video becomes seen only when cumulative real watch time reaches
 * min(10 s, 80% of its duration), with a 1 s minimum.
 */

export const MAX_SEEN_THRESHOLD_MS = 10_000;
export const MIN_SEEN_THRESHOLD_MS = 1_000;
export const MAX_VALID_DELTA_MS = 1_500;

/** threshold(duration_ms) = clamp(floor(0.8 * duration), 1000, 10000). */
export function threshold(durationMs: number): number {
  const eightyPercent = Math.floor(0.8 * durationMs);
  if (eightyPercent < MIN_SEEN_THRESHOLD_MS) {
    return MIN_SEEN_THRESHOLD_MS;
  }
  if (eightyPercent > MAX_SEEN_THRESHOLD_MS) {
    return MAX_SEEN_THRESHOLD_MS;
  }
  return eightyPercent;
}

/**
 * Whether a watch-time delta may be counted. Rules:
 * - only when the video is active and playing (checked by the caller),
 * - app must be in foreground (checked by the caller),
 * - delta must be positive and <= 1500 ms (seeks and pauses never count),
 * - loops count as continued watching (a loop produces a small positive delta).
 */
export function isCountableDelta(deltaMs: number): boolean {
  return Number.isFinite(deltaMs) && deltaMs > 0 && deltaMs <= MAX_VALID_DELTA_MS;
}

/** New accumulated watch time after adding a (already validated) delta. */
export function accumulate(currentWatchedMs: number, deltaMs: number): number {
  return Math.max(0, Math.round(currentWatchedMs + deltaMs));
}

/** Seen state for a given accumulated watch time. */
export function isSeen(watchedMs: number, durationMs: number): boolean {
  return watchedMs >= threshold(durationMs);
}

/**
 * Result of adding a watch delta: new totals + whether the seen threshold was
 * crossed exactly in this step (so the store can stamp seen_at once).
 */
export type WatchStepResult = {
  watchedMs: number;
  crossedSeen: boolean;
};

export function stepWatch(
  currentWatchedMs: number,
  deltaMs: number,
  durationMs: number,
  alreadySeen: boolean,
): WatchStepResult {
  const watchedMs = accumulate(currentWatchedMs, deltaMs);
  const crossedSeen = !alreadySeen && watchedMs >= threshold(durationMs);
  return { watchedMs, crossedSeen };
}

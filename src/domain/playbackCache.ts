/**
 * 8.3.0 — the playback-cache policy (PURE).
 *
 * `cache/myreels-play/` holds decrypted plaintext while a video plays. Its size
 * is the price of instant swiping: the wider the decrypt window, the more
 * megabytes sit on disk. The policy is a SETTING now, so he can trade speed for
 * space at any time without a new APK.
 */

export type PlaybackWindowBounds = { before: number; after: number };

export type PlaybackCacheConfig = PlaybackWindowBounds & {
  /** How many videos may be decrypted while the lock screen is still up. */
  warmMax: number;
  /** Wipe the decrypted playback temps on backgrounding and on locking. */
  autoClearOnExit: boolean;
};

/** Allowed values for each knob: 0, 1 or 2 (per the 8.3.0 spec). */
export const PLAYBACK_STEP_MAX = 2;

/**
 * 8.3.0 defaults: the current video plus the NEXT one, and NO pre-decrypt while
 * the lock screen is up. The old 2/2 window with 2 warm videos is what filled
 * the cache folder.
 */
export const PLAYBACK_CACHE_DEFAULTS: PlaybackCacheConfig = {
  before: 0,
  after: 1,
  warmMax: 0,
  autoClearOnExit: true,
};

/** The three presets the settings screen offers (labels live in strings.ar). */
export const PLAYBACK_WINDOW_PRESETS: readonly PlaybackWindowBounds[] = [
  { before: 0, after: 0 },
  { before: 0, after: 1 },
  { before: 1, after: 1 },
];

function step(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  const rounded = Math.round(n);
  if (rounded < 0) {
    return 0;
  }
  return rounded > PLAYBACK_STEP_MAX ? PLAYBACK_STEP_MAX : rounded;
}

/** Any stored/partial value -> a valid config (never throws). */
export function normalizePlaybackCacheConfig(
  input: Partial<PlaybackCacheConfig> | null | undefined,
): PlaybackCacheConfig {
  const raw = input ?? {};
  return {
    before: step(raw.before, PLAYBACK_CACHE_DEFAULTS.before),
    after: step(raw.after, PLAYBACK_CACHE_DEFAULTS.after),
    warmMax: step(raw.warmMax, PLAYBACK_CACHE_DEFAULTS.warmMax),
    autoClearOnExit:
      typeof raw.autoClearOnExit === 'boolean'
        ? raw.autoClearOnExit
        : PLAYBACK_CACHE_DEFAULTS.autoClearOnExit,
  };
}

export function sameWindowBounds(a: PlaybackWindowBounds, b: PlaybackWindowBounds): boolean {
  return a.before === b.before && a.after === b.after;
}

/** Index of the matching preset, or -1 when the pair is not one of them. */
export function presetIndexFor(bounds: PlaybackWindowBounds): number {
  return PLAYBACK_WINDOW_PRESETS.findIndex((p) => sameWindowBounds(p, bounds));
}

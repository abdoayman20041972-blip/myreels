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

/** Videos kept on each side of the current one: 0 to 3 (1/2/3 on the screen). */
export const PLAYBACK_STEP_MAX = 3;

/** Videos decrypted while the lock screen is up: 0, 1 or 2 (never more). */
export const WARM_STEP_MAX = 2;

/**
 * 8.3.2 defaults: ONE video on each side of the current one, and NO
 * pre-decrypt while the lock screen is up. The window is the user's choice
 * now (1, 2 or 3 per side); 1 is the default.
 */
export const PLAYBACK_CACHE_DEFAULTS: PlaybackCacheConfig = {
  before: 1,
  after: 1,
  warmMax: 0,
  autoClearOnExit: true,
};

/** The three presets the settings screen offers: 1, 2 or 3 videos per side. */
export const PLAYBACK_WINDOW_PRESETS: readonly PlaybackWindowBounds[] = [
  { before: 1, after: 1 },
  { before: 2, after: 2 },
  { before: 3, after: 3 },
];

function clamp(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  const rounded = Math.round(n);
  if (rounded < min) {
    return min;
  }
  return rounded > max ? max : rounded;
}

/** Any stored/partial value -> a valid config (never throws). */
export function normalizePlaybackCacheConfig(
  input: Partial<PlaybackCacheConfig> | null | undefined,
): PlaybackCacheConfig {
  const raw = input ?? {};
  return {
    // The screen only offers 1..3 per side now. A value stored by the older
    // presets (0/0 or 0/1) is lifted to 1, otherwise the window would stay at
    // the old width with no radio selected on the settings screen.
    before: clamp(raw.before, PLAYBACK_CACHE_DEFAULTS.before, 1, PLAYBACK_STEP_MAX),
    after: clamp(raw.after, PLAYBACK_CACHE_DEFAULTS.after, 1, PLAYBACK_STEP_MAX),
    warmMax: clamp(raw.warmMax, PLAYBACK_CACHE_DEFAULTS.warmMax, 0, WARM_STEP_MAX),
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

/** 8.3.5 — a video above this is prepared right after the password. */
export const LARGE_VIDEO_MIN_BYTES = 100 * 1024 * 1024;
/** At most this many large videos are prepared (he has one or two). */
export const LARGE_VIDEO_MAX_COUNT = 2;
/** Free space that must remain AFTER a large-video preparation. */
export const LARGE_VIDEO_FREE_RESERVE_BYTES = 256 * 1024 * 1024;

export type LargeVideoRow = {
  id: string;
  uri: string;
  sizeBytes: number;
  isEncrypted: boolean;
  visible: boolean;
  missing: boolean;
  createdAt: number;
};

/**
 * 8.3.5 — «فك تلقائي للفيديوهات فوق 100 ميجا بعد فتح القفل». PURE selection:
 * encrypted, visible, present, larger than the threshold, newest first, at
 * most `limit`. The space check stays in the service (it needs the disk).
 */
export function pickLargeEncryptedVideos(
  rows: readonly LargeVideoRow[],
  limit: number = LARGE_VIDEO_MAX_COUNT,
): LargeVideoRow[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (max === 0) {
    return [];
  }
  return rows
    .filter(
      (row) =>
        row.isEncrypted &&
        row.visible &&
        !row.missing &&
        Number.isFinite(row.sizeBytes) &&
        row.sizeBytes > LARGE_VIDEO_MIN_BYTES,
    )
    .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1))
    .slice(0, max);
}

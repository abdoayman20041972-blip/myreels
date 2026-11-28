/**
 * 8.0.0 — persisted "this video never yielded a thumbnail frame" memory. PURE.
 *
 * Without it every launch redoes the decrypts for videos that cannot give a
 * frame (e.g. no usable frame in the head and too large for the full
 * fallback). Entries carry the algorithm version and a time, so a better
 * backfill (version bump) or the passing of time retries them. Only
 * "no frame" outcomes are stored; transient causes (no space, key problem,
 * cancel) are never persisted.
 */
export const THUMB_FAIL_VERSION = 1;
export const THUMB_FAIL_RETRY_MS = 30 * 24 * 60 * 60 * 1000;

export type ThumbFailure = { t: number; v: number; r: string };
export type ThumbFailures = Record<string, ThumbFailure>;

/** Tolerant parse: junk gives an empty map, bad entries are dropped. */
export function parseThumbFailures(raw: string | null | undefined): ThumbFailures {
  if (!raw) {
    return {};
  }
  try {
    const data = JSON.parse(raw) as { items?: Record<string, unknown> };
    const out: ThumbFailures = {};
    for (const [id, e] of Object.entries(data?.items ?? {})) {
      const x = e as Partial<ThumbFailure> | null;
      if (x && typeof x.t === 'number' && typeof x.v === 'number' && typeof x.r === 'string') {
        out[id] = { t: x.t, v: x.v, r: x.r };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeThumbFailures(items: ThumbFailures): string {
  return JSON.stringify({ items });
}

/** True while the failure still counts (current version, not expired). */
export function isFailureActive(
  entry: ThumbFailure | undefined,
  now: number,
  version: number = THUMB_FAIL_VERSION,
  retryMs: number = THUMB_FAIL_RETRY_MS,
): boolean {
  if (!entry) {
    return false;
  }
  if (entry.v !== version) {
    return false;
  }
  return now - entry.t >= 0 && now - entry.t < retryMs;
}

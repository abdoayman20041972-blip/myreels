/**
 * Pure planning helpers for the parallel download engine (v3.0).
 *
 * The engine splits one large HTTP file into several byte ranges that are
 * fetched concurrently (each through its own resumable download), then
 * concatenates the chunks into the final file. Everything here is pure and
 * unit-testable: range planning, Content-Range parsing, live speed
 * estimation and human-readable byte formatting.
 */

/** Inclusive byte range [start, end]. */
type ByteRange = { start: number; end: number };

/** Files below this size are not worth the parallel machinery. */
const PARALLEL_MIN_FILE_BYTES = 4 * 1024 * 1024;
/** Every chunk must be at least this big, or connections are wasted. */
const PARALLEL_MIN_CHUNK_BYTES = 1024 * 1024;
/** Never more than this many simultaneous connections per file. */
const PARALLEL_MAX_CONNECTIONS = 6;

type PlanOptions = {
  maxConnections?: number;
  minChunkBytes?: number;
  minFileBytes?: number;
};

/**
 * Splits `totalBytes` into concurrent ranges.
 * - Returns [] when the total is invalid or below the parallel threshold.
 * - Returns 1 range when the file qualifies but one connection is enough.
 * The last range absorbs the division remainder.
 */
export function planChunks(totalBytes: number, opts: PlanOptions = {}): ByteRange[] {
  const maxConnections = Math.max(1, Math.floor(opts.maxConnections ?? PARALLEL_MAX_CONNECTIONS));
  const minChunkBytes = Math.max(1, Math.floor(opts.minChunkBytes ?? PARALLEL_MIN_CHUNK_BYTES));
  const minFileBytes = Math.max(1, Math.floor(opts.minFileBytes ?? PARALLEL_MIN_FILE_BYTES));

  if (!Number.isFinite(totalBytes) || totalBytes < minFileBytes) {
    return [];
  }
  const connections = Math.min(maxConnections, Math.ceil(totalBytes / minChunkBytes));
  if (connections <= 1) {
    return [{ start: 0, end: totalBytes - 1 }];
  }
  const base = Math.floor(totalBytes / connections);
  const ranges: ByteRange[] = [];
  let start = 0;
  for (let i = 0; i < connections; i += 1) {
    // Give the final chunk whatever is left so the sizes always add up.
    const end = i === connections - 1 ? totalBytes - 1 : start + base - 1;
    ranges.push({ start, end });
    start = end + 1;
  }
  return ranges;
}

/**
 * Live speed estimator: feed it the cumulative downloaded bytes (and a
 * monotonic clock) on every progress tick, and it returns an exponentially
 * smoothed bytes/second value (null until the second sample).
 */
type SpeedMeter = {
  push: (totalBytes: number, nowMs: number) => number | null;
  current: () => number | null;
};

const SPEED_SAMPLE_MIN_GAP_MS = 200;
const SPEED_SMOOTHING = 0.4; // weight of the newest instantaneous sample

export function createSpeedMeter(): SpeedMeter {
  let lastBytes: number | null = null;
  let lastAt = 0;
  let smoothed: number | null = null;
  return {
    push(totalBytes, nowMs) {
      if (lastBytes === null) {
        lastBytes = totalBytes;
        lastAt = nowMs;
        return smoothed;
      }
      const dtMs = nowMs - lastAt;
      if (dtMs < SPEED_SAMPLE_MIN_GAP_MS) {
        return smoothed;
      }
      const dtSec = dtMs / 1000;
      const instant = Math.max(0, (totalBytes - lastBytes) / dtSec);
      smoothed = smoothed == null ? instant : smoothed * (1 - SPEED_SMOOTHING) + instant * SPEED_SMOOTHING;
      lastBytes = totalBytes;
      lastAt = nowMs;
      return smoothed;
    },
    current: () => smoothed,
  };
}

/**
 * v5.5 — picks the If-Range validator for the chunk requests from the HEAD
 * probe's headers. A STRONG ETag is preferred; weak tags (W/"…") are
 * forbidden in If-Range (RFC 9110) and fall back to Last-Modified; a server
 * that offers neither simply gets no guard (the exact-size check stays the
 * last line of defense).
 */
export function pickRangeValidator(etag: string | null, lastModified: string | null): string | null {
  const strongTag = etag?.trim();
  if (strongTag && !strongTag.startsWith('W/')) {
    return strongTag;
  }
  return lastModified?.trim() || null;
}

/**
 * v5.5 — request headers for ONE chunk: its byte range plus, when a
 * validator exists, an If-Range guard. If the file changed on the server
 * since the probe, a compliant server answers 200 (the whole file) instead
 * of 206 — the chunk then fails its exact-size check instead of silently
 * corrupting the concatenation with bytes from a different revision.
 */
export function chunkRequestHeaders(
  start: number,
  end: number,
  validator: string | null,
): Record<string, string> {
  const headers: Record<string, string> = { Range: `bytes=${start}-${end}` };
  if (validator) {
    headers['If-Range'] = validator;
  }
  return headers;
}

/** 845_123 -> "845 KB/s"; 1_234_567 -> "1.2 MB/s". */
export function formatSpeed(bytesPerSec: number | null): string {
  if (bytesPerSec == null || !Number.isFinite(bytesPerSec) || bytesPerSec < 0) {
    return '';
  }
  if (bytesPerSec < 1024 * 512) {
    return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
  }
  const mb = bytesPerSec / (1024 * 1024);
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB/s`;
}

/** 900 -> "900 B"; 4_900_000 -> "4.7 MB"; 2_100_000_000 -> "2.0 GB". */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(1)} GB`;
}

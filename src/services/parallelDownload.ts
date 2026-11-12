import * as LegacyFS from 'expo-file-system/legacy';
import { Directory, File, Paths } from 'expo-file-system';
import { chunkRequestHeaders, createSpeedMeter, pickRangeValidator, planChunks } from '../domain/downloadPlan';
import { UA, fetchWithTimeout } from './net';

/**
 * Parallel download engine (v3.0): one big file, several connections.
 *
 * A HEAD probe checks whether the server advertises byte ranges and a usable
 * size. When it does, the file is split into ranges (domain/downloadPlan) and
 * every range is fetched by its own legacy DownloadResumable — the native
 * layer streams each chunk straight to disk, so JS memory stays flat no
 * matter the file size. The chunks are then concatenated into the destination
 * file through random-access FileHandles (4 MB windows) and cleaned up.
 *
 * Outcomes:
 * - 'ok'          — destUri holds the complete file.
 * - 'unsupported' — the server can't do ranges / no size / too small; the
 *                   caller falls back to the classic single connection.
 * - 'cancelled'   — cancel() was invoked.
 * - 'failed'      — every chunk attempt failed or the sizes didn't add up;
 *                   the caller may still fall back to a single connection.
 *
 * v5.5: chunk retries back off exponentially with jitter instead of
 * hammering a struggling server back-to-back, and every chunk request
 * carries an If-Range validator from the HEAD probe so a file that changed
 * server-side fails its exact-size check instead of silently corrupting
 * the concatenation.
 */

type ParallelOutcome =
  | { status: 'ok'; totalBytes: number }
  | { status: 'unsupported' }
  | { status: 'cancelled' }
  | { status: 'failed'; error: Error };

type ParallelHandle = {
  result: Promise<ParallelOutcome>;
  cancel: () => Promise<void>;
};

const PROBE_TIMEOUT_MS = 15_000;
/** v5.5 — wait before chunk retry #1 / #2 (plus jitter): exponential backoff. */
const CHUNK_RETRY_DELAYS_MS: readonly number[] = [500, 2000];
const RETRY_JITTER_MS = 250;
const CONCAT_WINDOW_BYTES = 4 * 1024 * 1024;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** HEAD-based range support probe (no response body is ever downloaded).
 *  v5.5 also captures the If-Range validator (strong ETag, else
 *  Last-Modified) the chunk requests replay on every attempt. */
async function probeRanges(
  url: string,
  signal: AbortSignal,
): Promise<{ total: number; validator: string | null } | 'unsupported'> {
  const res = await fetchWithTimeout(url, PROBE_TIMEOUT_MS, signal, {
    method: 'HEAD',
    headers: { 'User-Agent': UA },
  });
  if (!res.ok) {
    return 'unsupported'; // HEAD blocked or server error — single connection
  }
  const acceptRanges = (res.headers.get('accept-ranges') ?? '').toLowerCase();
  const length = Number(res.headers.get('content-length') ?? NaN);
  if (!acceptRanges.includes('bytes') || !Number.isFinite(length)) {
    return 'unsupported';
  }
  const chunks = planChunks(length);
  if (chunks.length <= 1) {
    return 'unsupported'; // too small to be worth the machinery
  }
  const validator = pickRangeValidator(res.headers.get('etag'), res.headers.get('last-modified'));
  return { total: length, validator };
}

/** Appends every chunk file (in order) into `dest` using bounded memory. */
async function concatenateChunks(chunkFiles: File[], dest: File): Promise<void> {
  if (dest.exists) {
    dest.delete();
  }
  dest.create();
  const outHandle = dest.open();
  try {
    for (const chunk of chunkFiles) {
      const inHandle = chunk.open();
      try {
        for (;;) {
          const window = await inHandle.readBytes(CONCAT_WINDOW_BYTES);
          if (window.length === 0) {
            break;
          }
          await outHandle.writeBytes(window);
        }
      } finally {
        inHandle.close();
      }
    }
  } finally {
    outHandle.close();
  }
}

export function startParallelFileDownload(
  url: string,
  destUri: string,
  onProgress?: (ratio: number, speedBps: number | null) => void,
): ParallelHandle {
  let cancelled = false;
  const controller = new AbortController(); // probe + cancel handshake
  const active: (LegacyFS.DownloadResumable | null)[] = [];
  let workDir: Directory | null = null;

  const finishCancel = async () => {
    controller.abort();
    for (const r of active) {
      try {
        await r?.cancelAsync();
      } catch {
        /* already finished */
      }
    }
  };

  const run = async (): Promise<ParallelOutcome> => {
    let plan: ReturnType<typeof planChunks> = [];
    try {
      let probe: Awaited<ReturnType<typeof probeRanges>>;
      try {
        probe = await probeRanges(url, controller.signal);
      } catch {
        // Probe failed (offline / timeout): let the single connection retry.
        return { status: 'unsupported' };
      }
      if (probe === 'unsupported') {
        return { status: 'unsupported' };
      }
      if (cancelled) {
        return { status: 'cancelled' };
      }

      const total = probe.total;
      const validator = probe.validator;
      plan = planChunks(total);
      const parent = new Directory(Paths.cache, 'myreels-downloads');
      workDir = new Directory(parent, `par-${Date.now()}`);
      workDir.create({ intermediates: true, idempotent: true });

      // Progress: each connection reports its own written bytes; the sum is
      // the global progress. Speed: EMA over the cumulative byte counter.
      const written = plan.map(() => 0);
      const meter = createSpeedMeter();
      let lastEmit = 0;
      const emit = (force = false) => {
        const now = Date.now();
        if (!force && now - lastEmit < 200) {
          return;
        }
        lastEmit = now;
        const sum = written.reduce((a, b) => a + b, 0);
        onProgress?.(Math.min(1, sum / total), meter.push(sum, now));
      };

      const downloadChunk = async (i: number): Promise<void> => {
        const { start, end } = plan[i];
        const expected = end - start + 1;
        const chunkFile = new File(workDir as Directory, `chunk-${i}`);
        const maxAttempts = CHUNK_RETRY_DELAYS_MS.length + 1;
        for (let attempt = 1; ; attempt += 1) {
          if (cancelled) {
            throw new Error('cancelled');
          }
          try {
            // A fresh resumable restarts the range cleanly (the previous
            // attempt's partial file is deleted first).
            await LegacyFS.deleteAsync(chunkFile.uri, { idempotent: true }).catch(() => {});
            const resumable = LegacyFS.createDownloadResumable(
              url,
              chunkFile.uri,
              { headers: { 'User-Agent': UA, ...chunkRequestHeaders(start, end, validator) } },
              (p) => {
                written[i] = p.totalBytesWritten;
                emit();
              },
            );
            active[i] = resumable;
            const result = await resumable.downloadAsync();
            if (cancelled) {
              throw new Error('cancelled');
            }
            if (!result || result.status < 200 || result.status >= 300) {
              throw new Error(`HTTP ${result?.status ?? 'unknown'} (chunk ${i + 1}/${plan.length})`);
            }
            const info = await LegacyFS.getInfoAsync(chunkFile.uri);
            const size = info.exists && 'size' in info ? info.size : 0;
            if (size !== expected) {
              // The server ignored the Range header (sent the whole file) or
              // truncated the response — neither is recoverable per chunk.
              throw new Error(
                `chunk ${i + 1}/${plan.length} is ${size} bytes, expected ${expected}`,
              );
            }
            written[i] = size;
            emit(true);
            return;
          } catch (error) {
            if (cancelled || attempt >= maxAttempts) {
              throw error;
            }
            // v5.5 — exponential backoff with jitter: hammering a struggling
            // server back-to-back mostly just doubled the failure.
            await sleep(CHUNK_RETRY_DELAYS_MS[attempt - 1] + Math.random() * RETRY_JITTER_MS);
          }
        }
      };

      try {
        await Promise.all(plan.map((_, i) => downloadChunk(i)));
      } catch (error) {
        if (cancelled) {
          return { status: 'cancelled' };
        }
        // Stop the sibling downloads immediately — their chunk files are
        // about to be cleaned up with the work directory.
        await finishCancel();
        throw error;
      }
      if (cancelled) {
        return { status: 'cancelled' };
      }

      await concatenateChunks(plan.map((_, i) => new File(workDir as Directory, `chunk-${i}`)), new File(destUri));
      onProgress?.(1, meter.current());
      return { status: 'ok', totalBytes: total };
    } catch (error) {
      if (cancelled) {
        return { status: 'cancelled' };
      }
      return { status: 'failed', error: toError(error) };
    } finally {
      if (workDir?.exists) {
        try {
          workDir.delete(); // recursive: chunk files go with it
        } catch {
          /* best effort */
        }
      }
    }
  };

  return {
    result: run(),
    cancel: async () => {
      cancelled = true;
      await finishCancel();
    },
  };
}

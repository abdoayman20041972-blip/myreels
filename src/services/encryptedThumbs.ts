import { useEffect, useState } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { ByteBudgetLru } from '../domain/decryptedCache';
import { bytesToBase64 } from '../domain/vaultCrypto';
import { appendErrorLog } from '../ui/errorLog';
import { useLockStore } from '../state/lockStore';
import { decryptBytes, encryptBytes, onDecryptedCacheClear } from './vaultCrypto';
import {
  decryptVideoForPlayback,
  decryptVideoHeadForPlayback,
  deletePlaybackFile,
  fileBytes,
  freeDiskBytes,
  onForceWipe,
} from './videoCrypto';
import { PREFETCH_FREE_RESERVE_BYTES } from '../domain/playbackBudget';
import {
  THUMB_FAIL_VERSION,
  isFailureActive,
  parseThumbFailures,
  serializeThumbFailures,
  type ThumbFailures,
} from '../domain/thumbFailures';

/**
 * Thumbnails of ENCRYPTED videos.
 *
 * The frame is stored ENCRYPTED (vault master key, same AES-GCM as the vault
 * photo thumbnails) in `myreels-vthumbs/<videoId>.thumb.mrlc` (document dir,
 * so it survives cache clears). It is decrypted only into a memory data URI
 * (byte-budgeted LRU), never into a plain file, and the memory is wiped with
 * the other decrypted caches (lock, background, force wipe).
 * The only plaintext on disk is the thumbnailer's own temp file, read and
 * deleted immediately. Best effort: a failure leaves the lock placeholder.
 */

const DIR_NAME = 'myreels-vthumbs';
const SUFFIX = '.thumb.mrlc';
const THUMB_WIDTH = 360;
const MEMORY_BYTES = 16 * 1024 * 1024;

const memory = new ByteBudgetLru(MEMORY_BYTES);
const listeners = new Set<() => void>();
const inflight = new Map<string, Promise<boolean>>();
let version = 0;
/** Bumped by every memory wipe: a decrypt that STARTED before a wipe must
 *  never put its frame back into the freshly wiped cache (the wipe race). */
let wipeEpoch = 0;

function dirIfExists(): Directory | null {
  const d = new Directory(Paths.document, DIR_NAME);
  return d.exists ? d : null;
}

function ensureDir(): Directory {
  const d = new Directory(Paths.document, DIR_NAME);
  if (!d.exists) {
    d.create({ idempotent: true });
  }
  return d;
}

function fileFor(dir: Directory, videoId: string): File {
  return new File(dir, `${videoId.replace(/[^A-Za-z0-9_-]/g, '_')}${SUFFIX}`);
}

function bump(): void {
  version += 1;
  for (const cb of [...listeners]) {
    cb();
  }
}

export function hasEncryptedThumb(videoId: string): boolean {
  try {
    const d = dirIfExists();
    return d != null && fileFor(d, videoId).exists;
  } catch {
    return false;
  }
}

/** Wipes the decrypted frames from memory (lock / background / force wipe). */
export function clearEncryptedThumbMemory(): void {
  memory.clear();
  wipeEpoch += 1;
  bump();
}

function removeQuietly(f: File): void {
  try {
    if (f.exists) {
      f.delete();
    }
  } catch {
    // best effort
  }
}

/** Deletes the stored thumb of one video (video deleted / decrypted back). */
export function dropEncryptedThumb(videoId: string): void {
  memory.delete(videoId);
  forgetFailure(videoId);
  try {
    const d = dirIfExists();
    if (d) {
      removeQuietly(fileFor(d, videoId));
    }
  } catch {
    // best effort
  }
}

/** Boot sweep: thumbs whose video is not an encrypted row any more. */
export function sweepEncryptedThumbs(keepIds: ReadonlySet<string>): number {
  let removed = 0;
  try {
    const d = dirIfExists();
    if (!d) {
      return 0;
    }
    for (const item of d.list()) {
      if (item instanceof File && item.name.endsWith(SUFFIX)) {
        const id = item.name.slice(0, -SUFFIX.length);
        if (!keepIds.has(id)) {
          removeQuietly(item);
          removed += 1;
        }
      }
    }
  } catch {
    // best effort
  }
  return removed;
}

/**
 * Renders a small frame from a PLAYABLE (plain) uri, stores it encrypted and
 * deletes every plaintext temp it made. Never throws. Returns true when a
 * thumb now exists.
 */
export type ThumbOptions = {
  /** Frame time in ms (default 1000). */
  timeMs?: number;
  /** Reject (and never store) a final frame smaller than this many bytes: a
   *  blank or half-decoded frame from a partial file compresses to almost
   *  nothing. Default 0 = no check (a full video is trusted). */
  minBytes?: number;
};

export function makeEncryptedThumb(
  videoId: string,
  plainVideoUri: string,
  options: ThumbOptions = {},
): Promise<boolean> {
  const running = inflight.get(videoId);
  if (running) {
    return running;
  }
  const job = (async (): Promise<boolean> => {
    const temps: string[] = [];
    try {
      const frame = await VideoThumbnails.getThumbnailAsync(plainVideoUri, {
        time: options.timeMs ?? 1000,
        quality: 0.7,
      });
      temps.push(frame.uri);
      let readUri = frame.uri;
      try {
        const small = await manipulateAsync(frame.uri, [{ resize: { width: THUMB_WIDTH } }], {
          compress: 0.7,
          format: SaveFormat.JPEG,
        });
        temps.push(small.uri);
        readUri = small.uri;
      } catch {
        // keep the full frame
      }
      const plain = await new File(readUri).bytes();
      if (options.minBytes !== undefined && plain.length < options.minBytes) {
        appendErrorLog({
          message: `[encryptedThumbs] frame of ${videoId} rejected: ${plain.length} B looks blank or partial`,
          at: Date.now(),
        });
        return false;
      }
      const sealed = await encryptBytes(plain);
      const dir = ensureDir();
      const target = fileFor(dir, videoId);
      const part = new File(dir, `${target.name}.part`);
      removeQuietly(part);
      part.create();
      await part.write(sealed);
      removeQuietly(target);
      await part.move(target);
      memory.delete(videoId);
      bump();
      return true;
    } catch (error) {
      appendErrorLog({
        message: `[encryptedThumbs] ${(error as Error).message}`,
        at: Date.now(),
      });
      return false;
    } finally {
      for (const uri of temps) {
        try {
          removeQuietly(new File(uri));
        } catch {
          // best effort
        }
      }
      inflight.delete(videoId);
    }
  })();
  inflight.set(videoId, job);
  return job;
}

// ── backfill for videos encrypted before thumbnails existed ────────────────
// A cell that has no stored thumb asks for one here. ONE worker, one video at
// a time: decrypt a temp copy (the same engine the player uses), cut a frame,
// store it encrypted, delete the temp. Only the cells actually on screen ask,
// so a scroll fills the grid without decrypting the whole library at once.
// Stops at once under the lock; a failure is remembered (no retry loop).
const backfillQueue = new Map<string, string>();
const backfillFailed = new Set<string>();
let backfillRunning = false;

/** First bytes decrypted for a backfill frame (moov is at the front of
 *  faststart files; one frame near the start needs a few MiB at most). */
export const BACKFILL_HEAD_BYTES = 8 * 1024 * 1024;
/** Only a video up to this size may fall back to a FULL decrypt for its frame. */
export const BACKFILL_FULL_FALLBACK_BYTES = 150 * 1024 * 1024;
/**
 * A head-only file holds just the first bytes, so its frame is cut EARLY:
 * 8 MiB cover 0.5 s of video up to about 134 Mbit/s, so a cut at 500 ms never
 * asks for samples past the end of the head. (A full video keeps 1000 ms.)
 */
export const HEAD_FRAME_TIME_MS = 500;
/**
 * A head frame must also look like a picture: a blank or half-decoded frame
 * (grey, green, black) compresses to a tiny JPEG, a real 360 px frame does
 * not. Smaller than this is rejected and never stored; the rule then falls
 * back to the size-capped full decrypt, or keeps the lock placeholder.
 */
export const HEAD_FRAME_MIN_BYTES = 4096;

function logBackfill(message: string): void {
  appendErrorLog({ message: `[encryptedThumbs] backfill ${message}`, at: Date.now() });
}

/** Cuts a frame from a temp copy and ALWAYS deletes that copy. */
async function thumbFromTemp(id: string, uri: string, options?: ThumbOptions): Promise<boolean> {
  try {
    return await makeEncryptedThumb(id, uri, options);
  } finally {
    deletePlaybackFile(uri);
  }
}

// ── persisted "no frame" failures ───────────────────────────────────────────
const FAILED_FILE = 'backfill-failed.json';
let persisted: ThumbFailures | null = null;

let loading: Promise<ThumbFailures> | null = null;
/** One write chain: every save runs after the previous one finished, and each
 *  serializes the state AT ITS TURN, so the file always ends as the newest. */
let writeChain: Promise<void> = Promise.resolve();

function loadPersisted(): Promise<ThumbFailures> {
  if (persisted) {
    return Promise.resolve(persisted);
  }
  loading ??= (async () => {
    let items: ThumbFailures = {};
    try {
      const d = dirIfExists();
      const f = d ? new File(d, FAILED_FILE) : null;
      if (f?.exists) {
        items = parseThumbFailures(await f.text());
      }
    } catch {
      items = {};
    }
    persisted ??= items;
    loading = null;
    return persisted;
  })();
  return loading;
}

function savePersisted(): Promise<void> {
  writeChain = writeChain.then(async () => {
    if (!persisted) {
      return;
    }
    try {
      const f = new File(ensureDir(), FAILED_FILE);
      if (!f.exists) {
        f.create();
      }
      await f.write(serializeThumbFailures(persisted));
    } catch (error) {
      logBackfill(`could not save the failure list: ${(error as Error).message}`);
    }
  });
  return writeChain;
}

async function rememberFailure(id: string, reason: string): Promise<void> {
  const items = await loadPersisted();
  items[id] = { t: Date.now(), v: THUMB_FAIL_VERSION, r: reason };
  await savePersisted();
}

function forgetFailure(id: string): void {
  if (persisted && id in persisted) {
    delete persisted[id];
    void savePersisted();
  }
}

type BackfillOutcome =
  | { kind: 'done' }
  | { kind: 'cancelled' }
  /** not enough room right now: nothing was tried, nothing is remembered */
  | { kind: 'skipped' }
  /** `persist`: the video cannot give a frame (remembered across launches) */
  | { kind: 'failed'; persist: boolean; reason: string };

const skipLogged = new Set<string>();

/** Optional work must leave the window's free-space reserve alone, so a
 *  backfill can never starve the video being played. Unknown free = no room. */
function hasRoomFor(bytes: number): boolean {
  const free = freeDiskBytes();
  return (
    Number.isFinite(free) && Number.isFinite(bytes) && free - bytes >= PREFETCH_FREE_RESERVE_BYTES
  );
}

/**
 * One backfill: head-only decrypt first (cheap, a few MiB written, frame cut
 * EARLY and checked); when no valid frame comes out, a full decrypt is tried
 * ONLY for videos up to BACKFILL_FULL_FALLBACK_BYTES. Anything else keeps the
 * lock placeholder and logs why. Every temp is deleted on every path.
 */
async function backfillOne(id: string, encUri: string): Promise<BackfillOutcome> {
  const shouldCancel = (): boolean => useLockStore.getState().locked;
  const skip = (what: string): BackfillOutcome => {
    if (!skipLogged.has(id)) {
      skipLogged.add(id);
      logBackfill(`${id}: skipped (${what}: free space reserve); will try again later`);
    }
    return { kind: 'skipped' };
  };
  if (!hasRoomFor(BACKFILL_HEAD_BYTES)) {
    return skip('head decrypt');
  }
  const head = await decryptVideoHeadForPlayback(encUri, id, BACKFILL_HEAD_BYTES, { shouldCancel });
  if (!head.ok) {
    if (head.reason === 'cancelled') {
      return { kind: 'cancelled' };
    }
    const reason = `head decrypt ${head.reason}${head.message ? `: ${head.message}` : ''}`;
    logBackfill(`${id}: ${reason}`);
    // a decrypt problem (key, space, i/o) is not proof the video has no frame
    return { kind: 'failed', persist: false, reason };
  }
  const options: ThumbOptions = head.complete
    ? {}
    : { timeMs: HEAD_FRAME_TIME_MS, minBytes: HEAD_FRAME_MIN_BYTES };
  if (await thumbFromTemp(id, head.uri, options)) {
    return { kind: 'done' };
  }
  if (head.complete) {
    logBackfill(`${id}: no frame could be cut from the whole video`);
    return { kind: 'failed', persist: true, reason: 'no-frame' };
  }
  const size = fileBytes(encUri);
  if (!Number.isFinite(size) || size > BACKFILL_FULL_FALLBACK_BYTES) {
    logBackfill(
      `${id}: no valid frame from the head and the video is too large (${size} B) for a full decrypt; keeping the placeholder`,
    );
    return { kind: 'failed', persist: true, reason: 'too-large' };
  }
  if (!hasRoomFor(size)) {
    return skip('full decrypt');
  }
  const full = await decryptVideoForPlayback(encUri, id, { shouldCancel });
  if (!full.ok) {
    if (full.reason === 'cancelled') {
      return { kind: 'cancelled' };
    }
    const reason = `full decrypt ${full.reason}${full.message ? `: ${full.message}` : ''}`;
    logBackfill(`${id}: ${reason}`);
    return { kind: 'failed', persist: false, reason };
  }
  if (await thumbFromTemp(id, full.uri)) {
    return { kind: 'done' };
  }
  logBackfill(`${id}: no frame could be cut from the full copy`);
  return { kind: 'failed', persist: true, reason: 'no-frame' };
}

async function runBackfill(): Promise<void> {
  if (backfillRunning) {
    return;
  }
  backfillRunning = true;
  try {
    const known = await loadPersisted();
    while (backfillQueue.size > 0) {
      if (useLockStore.getState().locked) {
        backfillQueue.clear();
        break;
      }
      const [id, encUri] = backfillQueue.entries().next().value as [string, string];
      backfillQueue.delete(id);
      if (hasEncryptedThumb(id)) {
        forgetFailure(id);
        continue;
      }
      if (isFailureActive(known[id], Date.now())) {
        backfillFailed.add(id); // failed on an earlier launch: not again yet
        continue;
      }
      const outcome = await backfillOne(id, encUri);
      if (outcome.kind === 'failed') {
        backfillFailed.add(id);
        if (outcome.persist) {
          await rememberFailure(id, outcome.reason);
        }
      } else if (outcome.kind === 'done') {
        forgetFailure(id);
      }
      // Breathe between videos so playback and scrolling stay smooth.
      await new Promise((r) => setTimeout(r, 400));
    }
  } finally {
    backfillRunning = false;
  }
}

/** Asks for the missing thumb of an encrypted video (no-op when it exists,
 *  already queued, or failed before). */
export function requestEncryptedThumbBackfill(videoId: string, encUri: string): void {
  if (
    backfillFailed.has(videoId) ||
    backfillQueue.has(videoId) ||
    inflight.has(videoId) ||
    hasEncryptedThumb(videoId) ||
    useLockStore.getState().locked
  ) {
    return;
  }
  backfillQueue.set(videoId, encUri);
  void runBackfill();
}

/** Test hook. */
export function resetBackfillForTests(): void {
  backfillQueue.clear();
  backfillFailed.clear();
  skipLogged.clear();
  persisted = null;
  loading = null;
  writeChain = Promise.resolve();
}

/** Test seam: the persisted-failure writers. */
export const failureStoreForTests = {
  remember: (id: string, reason: string): Promise<void> => rememberFailure(id, reason),
  forget: (id: string): void => forgetFailure(id),
  load: (): Promise<ThumbFailures> => loadPersisted(),
};

/** The decrypted frame as a memory data URI, or null when none exists. */
export async function loadEncryptedThumb(videoId: string): Promise<string | null> {
  const hit = memory.get(videoId);
  if (hit !== null) {
    return hit;
  }
  // Captured BEFORE the awaits: if a wipe (lock / background / force) lands
  // while the decrypt is in flight, the frame is NOT cached and the caller
  // gets null — the wiped cache stays wiped.
  const epoch = wipeEpoch;
  try {
    const d = dirIfExists();
    if (!d) {
      return null;
    }
    const f = fileFor(d, videoId);
    if (!f.exists) {
      return null;
    }
    const plain = await decryptBytes(await f.bytes());
    if (epoch !== wipeEpoch) {
      return null;
    }
    const dataUri = `data:image/jpeg;base64,${bytesToBase64(plain)}`;
    memory.put(videoId, dataUri);
    return dataUri;
  } catch {
    return null;
  }
}

/** The decrypted thumb for a row (null while none exists / after a wipe). */
export function useEncryptedThumb(
  videoId: string,
  enabled: boolean,
  encUri?: string | null,
): string | null {
  const [state, setState] = useState<{ id: string; v: number; uri: string | null }>({
    id: videoId,
    v: -1,
    uri: null,
  });
  const [tick, setTick] = useState(version);
  const locked = useLockStore((s) => s.locked);
  useEffect(() => {
    const cb = (): void => setTick(version);
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }, []);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    if (locked) {
      // The lock wipe's bump() reaches mounted thumbs WHILE LOCKED — and the
      // master key is not cleared on lock, so an immediate reload would
      // re-decrypt straight from disk under the lock screen. Show the lock
      // tile instead; the unlock (locked → false) re-runs this effect and
      // reloads.
      setState((prev) => (prev.uri === null ? prev : { id: videoId, v: tick, uri: null }));
      return;
    }
    let alive = true;
    void loadEncryptedThumb(videoId).then((uri) => {
      if (alive) {
        setState({ id: videoId, v: tick, uri });
      }
      if (uri === null && encUri) {
        requestEncryptedThumbBackfill(videoId, encUri);
      }
    });
    return () => {
      alive = false;
    };
  }, [videoId, enabled, tick, locked, encUri]);
  return enabled && !locked && state.id === videoId && state.v === tick ? state.uri : null;
}

onDecryptedCacheClear(clearEncryptedThumbMemory);
onForceWipe(clearEncryptedThumbMemory);

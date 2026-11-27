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
  onForceWipe,
} from './videoCrypto';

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
export function makeEncryptedThumb(videoId: string, plainVideoUri: string): Promise<boolean> {
  const running = inflight.get(videoId);
  if (running) {
    return running;
  }
  const job = (async (): Promise<boolean> => {
    const temps: string[] = [];
    try {
      const frame = await VideoThumbnails.getThumbnailAsync(plainVideoUri, {
        time: 1000,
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
 *  faststart files; one frame at 1 s needs a few MiB at most). */
export const BACKFILL_HEAD_BYTES = 8 * 1024 * 1024;
/** Only a video up to this size may fall back to a FULL decrypt for its frame. */
export const BACKFILL_FULL_FALLBACK_BYTES = 150 * 1024 * 1024;

function logBackfill(message: string): void {
  appendErrorLog({ message: `[encryptedThumbs] backfill ${message}`, at: Date.now() });
}

/** Cuts a frame from a temp copy and ALWAYS deletes that copy. */
async function thumbFromTemp(id: string, uri: string): Promise<boolean> {
  try {
    return await makeEncryptedThumb(id, uri);
  } finally {
    deletePlaybackFile(uri);
  }
}

/**
 * One backfill: head-only decrypt first (cheap, a few MiB written); when the
 * frame cannot be cut from it (e.g. the index is at the end of the file) a
 * full decrypt is tried ONLY for videos up to BACKFILL_FULL_FALLBACK_BYTES.
 * Anything else keeps the lock placeholder and logs why. Every temp is
 * deleted on every path.
 */
async function backfillOne(id: string, encUri: string): Promise<'done' | 'failed' | 'cancelled'> {
  const shouldCancel = (): boolean => useLockStore.getState().locked;
  const head = await decryptVideoHeadForPlayback(encUri, id, BACKFILL_HEAD_BYTES, { shouldCancel });
  if (!head.ok) {
    if (head.reason === 'cancelled') {
      return 'cancelled';
    }
    logBackfill(`${id}: head decrypt failed (${head.reason}${head.message ? `: ${head.message}` : ''})`);
    return 'failed';
  }
  if (await thumbFromTemp(id, head.uri)) {
    return 'done';
  }
  if (head.complete) {
    logBackfill(`${id}: no frame could be cut from the whole video`);
    return 'failed';
  }
  const size = fileBytes(encUri);
  if (!Number.isFinite(size) || size > BACKFILL_FULL_FALLBACK_BYTES) {
    logBackfill(`${id}: no frame from the head and the video is too large (${size} B) for a full decrypt; keeping the placeholder`);
    return 'failed';
  }
  const full = await decryptVideoForPlayback(encUri, id, { shouldCancel });
  if (!full.ok) {
    if (full.reason === 'cancelled') {
      return 'cancelled';
    }
    logBackfill(`${id}: full decrypt failed (${full.reason}${full.message ? `: ${full.message}` : ''})`);
    return 'failed';
  }
  if (await thumbFromTemp(id, full.uri)) {
    return 'done';
  }
  logBackfill(`${id}: no frame could be cut from the full copy`);
  return 'failed';
}

async function runBackfill(): Promise<void> {
  if (backfillRunning) {
    return;
  }
  backfillRunning = true;
  try {
    while (backfillQueue.size > 0) {
      if (useLockStore.getState().locked) {
        backfillQueue.clear();
        break;
      }
      const [id, encUri] = backfillQueue.entries().next().value as [string, string];
      backfillQueue.delete(id);
      if (hasEncryptedThumb(id)) {
        continue;
      }
      const outcome = await backfillOne(id, encUri);
      if (outcome === 'failed') {
        backfillFailed.add(id);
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
}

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

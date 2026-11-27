import { useEffect, useState } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { ByteBudgetLru } from '../domain/decryptedCache';
import { bytesToBase64 } from '../domain/vaultCrypto';
import { appendErrorLog } from '../ui/errorLog';
import { useLockStore } from '../state/lockStore';
import { decryptBytes, encryptBytes, onDecryptedCacheClear } from './vaultCrypto';
import { onForceWipe } from './videoCrypto';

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
export function useEncryptedThumb(videoId: string, enabled: boolean): string | null {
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
    });
    return () => {
      alive = false;
    };
  }, [videoId, enabled, tick, locked]);
  return enabled && !locked && state.id === videoId && state.v === tick ? state.uri : null;
}

onDecryptedCacheClear(clearEncryptedThumbMemory);
onForceWipe(clearEncryptedThumbMemory);

import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import { toError } from '../domain/toError';
import { createEmptyFile, promoteWithinFolder } from './externalFs';
import {
  EngineAborted,
  GCM_TAG_BYTES,
  decryptHeadStream,
  decryptStream,
  encryptStream,
  encryptedSizeFor,
  SPACE_SAFETY_MARGIN_BYTES,
  hasEnoughSpace,
  verifyAgainstSource,
  type ChunkCipher,
  type EngineOptions,
  type ReadableBytes,
  type WritableBytes,
} from '../domain/videoCrypto';
import { getVaultMasterKey, VAULT_TMP_DIR_NAME } from './vaultCrypto';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Prompt 6 — device plumbing for the chunked video engine (domain/videoCrypto).
 *
 * Native AES-256-GCM (expo-crypto) per 1 MiB chunk, random-access file
 * handles (expo-file-system): memory stays ~2 MiB for any file size, and the
 * work runs at native speed. Same Keystore master key as the encrypted photos.
 *
 * Safety rules:
 *  - everything is written to `<name>.part` first and renamed only after the
 *    result is VERIFIED (encrypt: byte-for-byte against the original; decrypt:
 *    every GCM tag), so a crash/cancel/full disk can never damage the source;
 *  - free space is checked before any work;
 *  - on ANY failure the `.part` file is deleted.
 */

export type VideoCryptoResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'no-space' | 'cancelled' | 'error' | 'key-unavailable';
      message?: string;
      /** no-space only: bytes the copy needs free (size + safety margin) and
       *  the free space that was read. */
      neededBytes?: number;
      freeBytes?: number;
    };

let keyPromise: Promise<AESEncryptionKey> | null = null;
function getKey(): Promise<AESEncryptionKey> {
  keyPromise ??= getVaultMasterKey()
    .then((bytes) => AESEncryptionKey.import(bytes))
    .catch((error) => {
      keyPromise = null;
      throw error;
    });
  return keyPromise;
}

const nativeCipher: ChunkCipher = {
  async seal(nonce, aad, plain) {
    const sealed = await aesEncryptAsync(plain, await getKey(), {
      nonce: { bytes: nonce },
      additionalData: aad,
      tagLength: GCM_TAG_BYTES,
    });
    return sealed.ciphertext({ includeTag: true, encoding: 'bytes' });
  },
  async open(nonce, aad, sealed) {
    const data = AESSealedData.fromParts(nonce, sealed, GCM_TAG_BYTES);
    return aesDecryptAsync(data, await getKey(), { additionalData: aad });
  },
};

function readerFor(file: File): { r: ReadableBytes; close: () => void } {
  const handle = file.open(FileMode.ReadOnly);
  const size = handle.size ?? file.size ?? 0;
  return {
    r: {
      size,
      async read(offset, length) {
        handle.offset = offset;
        return handle.readBytes(length);
      },
    },
    close: () => handle.close(),
  };
}

function writerFor(file: File): { w: WritableBytes; close: () => void } {
  // `file.create()` cannot make a new `.part` on the shared volume: its gate is
  // File.canWrite() of the file itself, which a file that is not there fails.
  // createEmptyFile() makes it through its own folder, on either root.
  if (!createEmptyFile(file.uri)) {
    throw new Error(`the destination file could not be created: ${file.uri}`);
  }
  const handle = file.open(FileMode.Truncate);
  return {
    w: {
      async append(bytes) {
        await handle.writeBytes(bytes);
      },
    },
    close: () => handle.close(),
  };
}

function removeQuietly(file: File): void {
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    // best effort: the boot cleaner retries
  }
}

function freeBytes(): number {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return Number.NaN; // unknown free space = refuse (never risk a full disk)
  }
}

/** Free disk space in bytes; NaN when the platform cannot say. */
export function freeDiskBytes(): number {
  return freeBytes();
}

/** Size of a file on disk in bytes (the encrypted size for an MRLV file, an
 *  upper bound of its decrypted copy); NaN when it cannot be read. */
export function fileBytes(uri: string): number {
  try {
    const size = new File(uri).size;
    return typeof size === 'number' && size > 0 ? size : Number.NaN;
  } catch {
    return Number.NaN;
  }
}

/**
 * 8.3.6 — one line of FACTS about the files a failing decrypt was working on.
 * A `NoSuchFileException` on the promote used to reach the log with the paths
 * redacted, so «decrypt failed» never said which file had gone.
 */
function fileFact(file: File): string {
  try {
    return `${file.name} exists=${String(file.exists)} size=${String(file.size)}`;
  } catch {
    return `${file.name} unreadable`;
  }
}

function describeDecrypt(enc: File, part: File, dst: File): string {
  let folder = 'unknown';
  try {
    folder = `${dst.parentDirectory.name} exists=${String(dst.parentDirectory.exists)}`;
  } catch {
    // the folder itself cannot be read: the rest of the line still helps
  }
  return `enc[${fileFact(enc)}] part[${fileFact(part)}] dst[${dst.name}] folder[${folder}]`;
}

function fail(
  error: unknown,
  where: string,
  detail?: string,
): Exclude<VideoCryptoResult, { ok: true }> {
  if (error instanceof EngineAborted) {
    return { ok: false, reason: 'cancelled' };
  }
  const err = toError(error);
  if (where === 'decrypt' && err.name === 'KeyUnavailableError') {
    // 8.0.0 — the vault key cannot be read right now: nothing is wrong with
    // the file, so say so (retryable) instead of a generic failure.
    appendErrorLog({ message: `[videoCrypto] ${where}: key unavailable`, at: Date.now() });
    return { ok: false, reason: 'key-unavailable', message: err.message };
  }
  appendErrorLog({
    message: `[videoCrypto] ${where}: ${err.message}${detail ? ` | ${detail}` : ''}`,
    stack: err.stack,
    at: Date.now(),
  });
  return { ok: false, reason: 'error', message: err.message };
}

/**
 * Plain video -> encrypted file at `dstUri` (verified against the original
 * before the rename). The caller deletes the original ONLY after an ok result
 * and after its DB row points at the encrypted file.
 */
export async function encryptVideoFile(
  srcUri: string,
  dstUri: string,
  options?: EngineOptions,
): Promise<VideoCryptoResult> {
  const src = new File(srcUri);
  const dst = new File(dstUri);
  const part = new File(`${dstUri}.part`);
  let reader: ReturnType<typeof readerFor> | null = null;
  let writer: ReturnType<typeof writerFor> | null = null;
  let moved = false;
  try {
    const size = src.size ?? 0;
    if (!(size > 0)) {
      return { ok: false, reason: 'error', message: 'source is empty or unreadable' };
    }
    if (!hasEnoughSpace(freeBytes(), encryptedSizeFor(size))) {
      return { ok: false, reason: 'no-space' };
    }
    removeQuietly(part);
    reader = readerFor(src);
    writer = writerFor(part);
    await encryptStream(
      reader.r,
      writer.w,
      nativeCipher,
      await Crypto.getRandomBytesAsync(8),
      options,
    );
    writer.close();
    writer = null;
    // Prove it opens AND equals the original before anything else happens.
    const check = readerFor(part);
    try {
      await verifyAgainstSource(check.r, reader.r, nativeCipher, options);
    } finally {
      check.close();
    }
    reader.close();
    reader = null;
    // Same folder, so a rename does the job — and it is the only form that
    // works on the shared volume, where move() asks for WRITE on a destination
    // that does not exist yet. It is synchronous, so the `dst.exists` check
    // below cannot race it (the old un-awaited move() did, which produced
    // «تعذر تشغيل هذا الفيديو»).
    promoteWithinFolder(part.uri, dst.uri);
    // expo-file-system's move() REPOINTS `part.uri` at the destination. The
    // `finally` below used to delete `part` — i.e. the freshly written result
    // itself — so every "successful" encrypt/decrypt produced no file.
    moved = true;
    if (!dst.exists) {
      return { ok: false, reason: 'error', message: 'encrypted file missing after rename' };
    }
    return { ok: true };
  } catch (error) {
    return fail(error, 'encrypt');
  } finally {
    try {
      reader?.close();
      writer?.close();
    } catch {
      // ignore
    }
    if (!moved) {
      removeQuietly(part);
    }
  }
}

/** Encrypted file -> plain file at `dstUri` (every GCM tag verified). */
export async function decryptVideoFile(
  encUri: string,
  dstUri: string,
  options?: EngineOptions,
): Promise<VideoCryptoResult> {
  const enc = new File(encUri);
  const dst = new File(dstUri);
  const part = new File(`${dstUri}.part`);
  let reader: ReturnType<typeof readerFor> | null = null;
  let writer: ReturnType<typeof writerFor> | null = null;
  let moved = false;
  try {
    const encSize = enc.size ?? 0;
    // v7.2.1 — a decrypt only writes a temp copy and never touches the
    // encrypted original, so an UNKNOWN free-space reading (NaN) must not
    // refuse playback; only a KNOWN shortage does.
    const free = freeBytes();
    if (Number.isFinite(free) && !hasEnoughSpace(free, encSize)) {
      appendErrorLog({
        message: `[videoCrypto] decrypt refused: no space (needs ${encSize + SPACE_SAFETY_MARGIN_BYTES}, free ${free})`,
        at: Date.now(),
      });
      return {
        ok: false,
        reason: 'no-space',
        neededBytes: encSize + SPACE_SAFETY_MARGIN_BYTES,
        freeBytes: free,
      };
    }
    removeQuietly(part);
    reader = readerFor(enc);
    writer = writerFor(part);
    const w = writer.w;
    await decryptStream(reader.r, nativeCipher, (plain) => w.append(plain), options);
    writer.close();
    writer = null;
    reader.close();
    reader = null;
    promoteWithinFolder(part.uri, dst.uri);
    moved = true; // see encryptVideoFile: the rename repoints `part` at dst
    if (!dst.exists) {
      return { ok: false, reason: 'error', message: 'decrypted file missing after rename' };
    }
    return { ok: true };
  } catch (error) {
    return fail(error, 'decrypt', describeDecrypt(enc, part, dst));
  } finally {
    try {
      reader?.close();
      writer?.close();
    } catch {
      // ignore
    }
    if (!moved) {
      removeQuietly(part);
    }
  }
}

/**
 * 8.0.0 — proves an encrypted file opens (every GCM tag) AND equals the plain
 * file byte for byte. Throws on ANY doubt (missing file, key problem, tag or
 * content mismatch). Used before a parked original is deleted for good.
 */
export async function verifyEncryptedMatchesPlain(
  encUri: string,
  plainUri: string,
  options?: EngineOptions,
): Promise<void> {
  const enc = new File(encUri);
  const plain = new File(plainUri);
  if (!enc.exists || !plain.exists) {
    throw new Error('verification failed: a file is missing');
  }
  let a: ReturnType<typeof readerFor> | null = null;
  let b: ReturnType<typeof readerFor> | null = null;
  try {
    a = readerFor(enc);
    b = readerFor(plain);
    await verifyAgainstSource(a.r, b.r, nativeCipher, options);
  } finally {
    try {
      a?.close();
      b?.close();
    } catch {
      // ignore
    }
  }
}

// ── the ONE playback temp place ─────────────────────────────────────────────

const PLAY_DIR_NAME = 'myreels-play';
let playSeq = 0;

/** v7.2.1 — temp files a player is using RIGHT NOW. A cleaner that runs for
 *  some other reason (a failed share/save decrypt, the boot sweep finishing
 *  late) used to delete the file under the player, which then reported
 *  «تعذر تشغيل هذا الفيديو». Only a lock/background wipe (`force`) may remove
 *  them. */
const inUseUris = new Set<string>();

export function markPlaybackInUse(uri: string): void {
  inUseUris.add(uri);
}

function playDir(): Directory {
  const dir = new Directory(Paths.cache, PLAY_DIR_NAME);
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }
  return dir;
}

/** Decrypts into the single known playback directory and returns the temp uri. */
export async function decryptVideoForPlayback(
  encUri: string,
  videoId: string,
  options?: EngineOptions,
): Promise<{ ok: true; uri: string } | Exclude<VideoCryptoResult, { ok: true }>> {
  const safeId = videoId.replace(/[^A-Za-z0-9_-]/g, '_');
  // Unique per call: a quick swipe away and back starts a second decrypt of
  // the same video while the cancelled first one is still winding down; with
  // a shared name its cleanup (.part removal) could break the new run.
  playSeq += 1;
  const target = new File(playDir(), `${safeId}-${playSeq}.mp4`);
  const result = await decryptVideoFile(encUri, target.uri, options);
  return result.ok ? { ok: true, uri: target.uri } : result;
}

/**
 * 8.0.0 — a playback temp holding only the FIRST `maxBytes` of the decrypted
 * video (whole chunks), for cutting one thumbnail frame without decrypting
 * (and writing) the entire file. `complete` is true when the file was smaller
 * than the head, i.e. the temp is the full video. Same temp place, same
 * `.part` + rename, same cleanup on every failure as a full decrypt; the
 * caller deletes the returned file (the boot sweep catches an app kill).
 */
export async function decryptVideoHeadForPlayback(
  encUri: string,
  videoId: string,
  maxBytes: number,
  options?: EngineOptions,
): Promise<
  { ok: true; uri: string; complete: boolean } | Exclude<VideoCryptoResult, { ok: true }>
> {
  const safeId = videoId.replace(/[^A-Za-z0-9_-]/g, '_');
  playSeq += 1;
  let reader: ReturnType<typeof readerFor> | null = null;
  let writer: ReturnType<typeof writerFor> | null = null;
  let part: File | null = null;
  let moved = false;
  try {
    const target = new File(playDir(), `${safeId}-head-${playSeq}.mp4`);
    part = new File(`${target.uri}.part`);
    const enc = new File(encUri);
    const encSize = enc.size ?? 0;
    const need = Math.min(maxBytes, encSize);
    const free = freeBytes();
    if (Number.isFinite(free) && !hasEnoughSpace(free, need)) {
      return {
        ok: false,
        reason: 'no-space',
        neededBytes: need + SPACE_SAFETY_MARGIN_BYTES,
        freeBytes: free,
      };
    }
    removeQuietly(part);
    reader = readerFor(enc);
    writer = writerFor(part);
    const w = writer.w;
    const written = await decryptHeadStream(reader.r, nativeCipher, (p) => w.append(p), maxBytes, options);
    writer.close();
    writer = null;
    // plain size is encSize minus header and tags; "complete" = no more chunks
    const complete = encSize <= encryptedSizeFor(written);
    reader.close();
    reader = null;
    promoteWithinFolder(part.uri, target.uri);
    moved = true; // the rename repoints `part` at the target
    if (!target.exists) {
      return { ok: false, reason: 'error', message: 'head file missing after rename' };
    }
    return { ok: true, uri: target.uri, complete };
  } catch (error) {
    return fail(error, 'decrypt');
  } finally {
    try {
      reader?.close();
      writer?.close();
    } catch {
      // ignore
    }
    if (!moved && part) {
      removeQuietly(part);
    }
  }
}

/**
 * The cleaner: deletes every decrypted temp file (and leftover `.part`),
 * except `keepUri` (the video currently playing). Never throws. Returns how
 * many files it removed. Called on video change, leaving the player, app lock,
 * every launch, and after any failed operation.
 */
const wipeListeners = new Set<() => void>();
/** Called after a FORCE wipe (lock/background) so caches forget their copies. */
export function onForceWipe(cb: () => void): () => void {
  wipeListeners.add(cb);
  return () => wipeListeners.delete(cb);
}

export function cleanPlaybackTemp(keepUri?: string | null, force = false): number {
  let removed = 0;
  try {
    const dir = new Directory(Paths.cache, PLAY_DIR_NAME);
    if (!dir.exists) {
      return 0;
    }
    for (const item of dir.list()) {
      if (
        item instanceof File &&
        item.uri !== keepUri &&
        (force || !inUseUris.has(item.uri))
      ) {
        // A deleted temp must never leave its in-use marker behind: a stale
        // marker would protect a DIFFERENT file that later reuses the name.
        inUseUris.delete(item.uri);
        removeQuietly(item);
        removed += 1;
      }
    }
  } catch (error) {
    appendErrorLog({
      message: `[videoCrypto] cleaner failed: ${toError(error).message}`,
      at: Date.now(),
    });
  }
  if (force) {
    for (const cb of [...wipeListeners]) {
      cb();
    }
  }
  return removed;
}

/** One short line about a temp file (diagnostics on the error card). */
export function describePlaybackFile(uri: string | null | undefined): string {
  if (!uri) {
    return 'file=none';
  }
  try {
    const file = new File(uri);
    return file.exists ? `file=${file.size ?? '?'}B` : 'file=MISSING';
  } catch {
    return 'file=?';
  }
}

/** Deletes ONE decrypted playback temp file (only inside the playback dir). */
export function deletePlaybackFile(uri: string | null | undefined): void {
  if (!uri) {
    return;
  }
  try {
    const dir = new Directory(Paths.cache, PLAY_DIR_NAME);
    if (uri.startsWith(dir.uri)) {
      inUseUris.delete(uri);
      removeQuietly(new File(uri));
    }
  } catch {
    // best effort: the boot cleaner removes anything left
  }
}

let spaceReclaimer: (() => Promise<void>) | null = null;
/** The playback window registers how to free its decrypted copies. */
export function setSpaceReclaimer(fn: (() => Promise<void>) | null): void {
  spaceReclaimer = fn;
}

let shareSeq = 0;

/**
 * Full-review fix 4 — a decrypted copy FOR SHARING lives in the age-gated
 * vault-tmp dir (myreels-vault-tmp), NOT in the playback dir: the
 * lock/background wipe force-cleans myreels-play, and a finally-delete right
 * after the sheet returns can pull the file from under a receiver still
 * reading it (a big video copied into WhatsApp). sweepVaultTempFiles owns
 * this copy's lifetime (in-flight shares younger than 5 minutes survive).
 * Same .part + verify + rename guarantees as every decrypt.
 */
export async function decryptVideoForShare(
  row: { id: string; uri: string },
  options?: EngineOptions,
): Promise<{ ok: true; uri: string } | Exclude<VideoCryptoResult, { ok: true }>> {
  const dir = new Directory(Paths.cache, VAULT_TMP_DIR_NAME);
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }
  shareSeq += 1;
  const safeId = row.id.replace(/[^A-Za-z0-9_-]/g, '_');
  const target = new File(dir, `share-${safeId}-${Date.now()}-${shareSeq}.mp4`);
  let result = await decryptVideoFile(row.uri, target.uri, options);
  if (!result.ok && result.reason === 'no-space' && spaceReclaimer) {
    try {
      await spaceReclaimer();
    } catch {
      // best effort: the retry below reports the real outcome
    }
    result = await decryptVideoFile(row.uri, target.uri, options);
  }
  return result.ok ? { ok: true, uri: target.uri } : result;
}

/**
 * A plain, readable file for an encrypted row (share, save to gallery,
 * duplicates...). `release()` deletes the temp copy. For a plain row it
 * returns the row's own uri and release() does nothing.
 */
export async function materializePlain(row: {
  id: string;
  uri: string;
  is_encrypted?: 0 | 1;
}): Promise<
  { ok: true; uri: string; release: () => void } | Exclude<VideoCryptoResult, { ok: true }>
> {
  if (row.is_encrypted !== 1) {
    return { ok: true, uri: row.uri, release: () => undefined };
  }
  let result = await decryptVideoForPlayback(row.uri, `x-${row.id}`);
  if (!result.ok && result.reason === 'no-space' && spaceReclaimer) {
    // The playback window may be holding decrypted neighbour copies (or a
    // prefetch is writing one): give that space back once and try again.
    try {
      await spaceReclaimer();
    } catch {
      // best effort: the retry below reports the real outcome
    }
    result = await decryptVideoForPlayback(row.uri, `x-${row.id}`);
  }
  if (!result.ok) {
    // A failed decrypt already removed its own `.part` (decryptVideoFile) and
    // never created the target, so there is nothing to clean. The old blanket
    // cleanPlaybackTemp() here also deleted the `.part` of a prefetch or a
    // thumbnail head decrypt running at the same time (a silent failure).
    return result;
  }
  return { ok: true, uri: result.uri, release: () => deletePlaybackFile(result.uri) };
}

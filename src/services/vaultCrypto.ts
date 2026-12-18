import { Directory, File, Paths } from 'expo-file-system';
import { createEmptyFile, promoteWithinFolder } from './externalFs';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { gcm } from '@noble/ciphers/aes.js';
import { ByteBudgetLru, shouldDownsample } from '../domain/decryptedCache';
import {
  ENCRYPTED_SUFFIX,
  GCM_NONCE_BYTES,
  MASTER_KEY_BYTES,
  THUMB_WIDTH_PX,
  VAULT_MAGIC,
  bytesToBase64,
  bytesToHex,
  displayNameOf,
  encryptedNameOf,
  hasVaultMagic,
  hexToBytes,
  imageMimeFor,
  isEncryptedName,
  shouldEncryptAtRest,
  thumbNameOf,
} from '../domain/vaultCrypto';
import { vaultDirName, type VaultKind } from '../domain/mediaVault';
import { appendErrorLog } from '../ui/errorLog';
import { encryptedDataMayExist } from './encryptedDataProbe';

/**
 * v4.2 — the ENCRYPTION service (device plumbing around domain/vaultCrypto).
 *
 * Threat model: the vault already lives in the app sandbox (invisible to
 * every other app, the gallery and file managers — that part is the OS
 * guarantee). What sandboxing alone does NOT stop:
 *  - ADB backups / cloud backups pulling the whole files dir (also closed
 *    off by android:allowBackup=false as of v4.2), and
 *  - ROOT file managers browsing /data directly.
 * AES-256-GCM at rest closes both: without the Keystore-held key the bytes
 * are indistinguishable from noise, and the GCM tag makes silent tampering
 * impossible (a modified file FAILS to decrypt instead of half-rendering).
 *
 * The master key is 32 random bytes generated once, stored via
 * expo-secure-store (Android Keystore-encrypted). If the key is ever lost
 * (device change without the files — they never travel anyway), encrypted
 * entries fail to decrypt and are reported, never faked.
 */

const KEY_ALIAS = 'myreels.vault.master.v1';

/** Byte equality for two buffers of any length (a mismatch in length is a
 *  mismatch — no prefix comparison). */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** 8.0.0 — the master key cannot be read and replacing it would orphan
 *  encrypted data. Retryable: nothing was changed. */
export class KeyUnavailableError extends Error {
  constructor() {
    super('vault master key unavailable');
    this.name = 'KeyUnavailableError';
  }
}

let masterKeyCache: Uint8Array | null = null;

/** 8.0.0 — after a KeyUnavailableError, further callers fail at once for a
 *  short while: a batch (a migration of 200 files) must not pay the Keystore
 *  re-read pauses and the disk probe once PER ITEM. */
const KEY_UNAVAILABLE_COOLDOWN_MS = 20_000;
let keyUnavailableUntil = 0;

/** Test hook. */
export function resetMasterKeyStateForTests(): void {
  masterKeyCache = null;
  masterKeyPromise = null;
  keyUnavailableUntil = 0;
}

function validStoredKey(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.length === MASTER_KEY_BYTES * 2 && /^[0-9a-f]+$/i.test(value);
}

/**
 * H-01 (تقرير المرحلة 6) — the ONE in-flight creation promise. Before it
 * existed, two parallel first-use callers (e.g. an image import racing the
 * vault's encrypt migration) BOTH read `null` from SecureStore, each
 * generated its own random key, and the second `setItemAsync` silently
 * replaced the first in the Keystore — every file sealed with the first
 * key became PERMANENTLY undecryptable. All callers now await the SAME
 * creation; the promise is dropped only on failure so a transient
 * Keystore error stays retryable.
 */
let masterKeyPromise: Promise<Uint8Array> | null = null;

/** Reads the stored key or creates it once (the shared in-flight promise
 *  makes "create once" true even under parallel first use). */
async function loadOrCreateMasterKey(): Promise<Uint8Array> {
  let stored = await SecureStore.getItemAsync(KEY_ALIAS);
  // v7.2.1 — a Keystore read can come back empty TRANSIENTLY (just after a
  // boot or an update). Creating a replacement key on that single read would
  // permanently orphan every encrypted photo and video, so a missing key is
  // re-read a few times, with a pause, before a new one is ever created.
  for (let attempt = 0; attempt < 3 && !stored; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    stored = await SecureStore.getItemAsync(KEY_ALIAS);
  }
  if (validStoredKey(stored)) {
    masterKeyCache = hexToBytes(stored as string);
    return masterKeyCache;
  }
  // 8.0.0 — NEVER replace the key while anything sealed with it may exist.
  // A missing or corrupt Keystore entry used to be "fixed" by creating a new
  // key, which made every encrypted video and photo permanently unopenable
  // (and the stored value was overwritten, so a later Keystore recovery could
  // not bring the old key back). Now the stored value is left alone and the
  // caller gets a loud, retryable error. A key is created only when the
  // device holds nothing encrypted (true first use).
  if (await encryptedDataMayExist()) {
    appendErrorLog({
      message: stored
        ? `[vaultCrypto] stored master key has wrong length (${stored.length} hex chars) and encrypted data exists: NOT replacing it`
        : '[vaultCrypto] master key not readable and encrypted data exists: NOT creating a new key',
      at: Date.now(),
    });
    throw new KeyUnavailableError();
  }
  appendErrorLog({
    message: stored
      ? '[vaultCrypto] stored master key unusable and nothing encrypted exists: creating a new one'
      : '[vaultCrypto] first use: creating the master key',
    at: Date.now(),
  });
  // Re-read RIGHT before the write: a key that appeared meanwhile (another
  // process, a Keystore that woke up) must win over a fresh one.
  const late = await SecureStore.getItemAsync(KEY_ALIAS);
  if (validStoredKey(late)) {
    masterKeyCache = hexToBytes(late as string);
    return masterKeyCache;
  }
  const fresh = Crypto.getRandomBytes(MASTER_KEY_BYTES);
  const freshHex = bytesToHex(fresh);
  await SecureStore.setItemAsync(KEY_ALIAS, freshHex);
  // Read back: the key is used only if it really persisted. Otherwise files
  // sealed with it would be lost with the process.
  const check = await SecureStore.getItemAsync(KEY_ALIAS);
  if (check !== freshHex) {
    appendErrorLog({
      message: '[vaultCrypto] the new master key did not persist (read-back differs): not using it',
      at: Date.now(),
    });
    throw new KeyUnavailableError();
  }
  masterKeyCache = fresh;
  return masterKeyCache;
}

/** The Keystore-backed master key, created on first use. Never on disk. */
function getMasterKey(): Promise<Uint8Array> {
  if (masterKeyCache) {
    return Promise.resolve(masterKeyCache);
  }
  if (!masterKeyPromise && Date.now() < keyUnavailableUntil) {
    return Promise.reject(new KeyUnavailableError());
  }
  masterKeyPromise ??= loadOrCreateMasterKey().catch((error) => {
    // Only a FAILURE drops the shared promise — retrying a transient
    // Keystore outage must be possible.
    masterKeyPromise = null;
    if (error instanceof KeyUnavailableError) {
      keyUnavailableUntil = Date.now() + KEY_UNAVAILABLE_COOLDOWN_MS;
    }
    throw error;
  });
  return masterKeyPromise;
}

/** AES-256-GCM seal: magic + nonce + ciphertext||tag.
 *
 * H-09 (تقرير المرحلة 6) — DESIGN DECISION, documented: the report proposes
 * chunked/streaming AES-GCM (a 0x02 header) for large files to cut the
 * ~3x memory peak. That redesign was deliberately NOT taken here: a new
 * on-disk format means re-migrating every existing vault entry and cannot
 * be validated on a real device under the project's no-build rule — a
 * format bug bricks the vault permanently. The chosen safety profile
 * keeps the proven whole-file 0x01 format + the 50 MB cap (over-cap files
 * stay sandboxed-but-plaintext and are LISTED as encrypted:false), and
 * takes the free win below: the unseal path no longer copies the payload
 * twice (subarray views instead of slices), which removes a full
 * file-size duplicate from the decrypt peak. */
export async function encryptBytes(plain: Uint8Array): Promise<Uint8Array> {
  const key = await getMasterKey();
  const nonce = Crypto.getRandomBytes(GCM_NONCE_BYTES);
  const sealed = gcm(key, nonce).encrypt(plain);
  const out = new Uint8Array(VAULT_MAGIC.length + nonce.length + sealed.length);
  out.set(VAULT_MAGIC, 0);
  out.set(nonce, VAULT_MAGIC.length);
  out.set(sealed, VAULT_MAGIC.length + nonce.length);
  return out;
}

/** Unseal a whole encrypted payload (throws on bad magic or bad GCM tag).
 *  H-09 — `subarray` VIEWS instead of `slice` COPIES: unsealing a 50 MB
 *  entry used to duplicate the whole payload twice more on top of the
 *  plaintext it returns (~150 MB peak under Hermes); the views are
 *  zero-copy and @noble's GCM consumes them directly. */
export async function decryptBytes(payload: Uint8Array): Promise<Uint8Array> {
  const headerLen = VAULT_MAGIC.length + GCM_NONCE_BYTES;
  if (!hasVaultMagic(payload) || payload.length <= headerLen) {
    throw new Error('not a myreels encrypted file');
  }
  const key = await getMasterKey();
  const nonce = payload.subarray(VAULT_MAGIC.length, headerLen);
  const sealed = payload.subarray(headerLen);
  return gcm(key, nonce).decrypt(sealed);
}

/**
 * Encrypts `source` (a plain vault file) into its `.mrlc` sibling in the SAME
 * directory. Write-temp → verify-magic → move → delete-original, so a crash
 * mid-way can never lose the plaintext before the ciphertext is proven good.
 * Returns the encrypted file's uri, or null when the size cap says "keep
 * plaintext" (caller keeps the file as a sandboxed-but-unencrypted entry).
 */
export async function encryptVaultFileAt(sourceUri: string): Promise<string | null> {
  const source = new File(sourceUri);
  if (!source.exists) {
    throw new Error(`encrypt: source missing (${sourceUri})`);
  }
  if (!shouldEncryptAtRest(source.size)) {
    return null;
  }
  const dirUri = sourceUri.slice(0, sourceUri.lastIndexOf('/'));
  const finalName = encryptedNameOf(source.name);
  const target = new File(dirUri, finalName);
  if (target.exists) {
    // An interrupted earlier run left a ciphertext behind — never overwrite
    // it blindly; surface the collision so the caller keeps the plaintext.
    throw new Error(`encrypt: target already exists (${finalName})`);
  }
  const temp = new File(dirUri, `${finalName}.tmp`);
  try {
    const plain = await source.bytes();
    // A new file on the shared volume cannot be made by File.write() alone:
    // it creates through File.create(), which fails that root's WRITE gate.
    if (!createEmptyFile(temp.uri)) {
      throw new Error(`the ciphertext temp could not be created: ${temp.uri}`);
    }
    await temp.write(await encryptBytes(plain));
    // v5.7 — verify the magic by reading just the HEADER, not the whole
    // ciphertext: the old full re-read meant a ~3x file-size memory peak
    // (plain + sealed + verify buffers) on a 50 MB entry.
    let headOk = false;
    try {
      const h = temp.open();
      try {
        headOk = hasVaultMagic(h.readBytesSync(VAULT_MAGIC.length));
      } finally {
        h.close();
      }
    } catch {
      headOk = false;
    }
    if (!temp.exists || !headOk) {
      throw new Error('ciphertext verify failed');
    }
    // L5 (review) — a header is 5 bytes: a truncated or half-written
    // ciphertext passed that check and the plaintext was then deleted, which
    // is the one way this path can lose a photo. Decrypt what was actually
    // written and compare it byte for byte with the plaintext we started from
    // — the same proof the video path uses (verifyAgainstSource). A failed
    // GCM tag or a short payload both throw out of decryptBytes.
    let roundTrip: Uint8Array;
    try {
      roundTrip = await decryptBytes(await temp.bytes());
    } catch {
      throw new Error('ciphertext verify failed (unreadable)');
    }
    if (!sameBytes(roundTrip, plain)) {
      throw new Error('ciphertext verify failed (round-trip mismatch)');
    }
    promoteWithinFolder(temp.uri, target.uri);
    source.delete();
    return target.uri;
  } catch (error) {
    try {
      if (temp.exists) {
        temp.delete();
      }
    } catch {
      /* best effort */
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Renders a small JPEG thumbnail from `sourceUri`, encrypts it and writes it
 * as the `.thumb.mrlc` sibling of the (soon encrypted) photo. Best effort:
 * failures are logged and simply leave the entry without a thumbnail (the
 * grid falls back to decrypting the full photo).
 */
export async function writeEncryptedThumb(
  sourceUri: string,
  entryFinalName: string,
): Promise<boolean> {
  return writeEncryptedThumbInto(
    sourceUri,
    sourceUri.slice(0, sourceUri.lastIndexOf('/')),
    entryFinalName,
  );
}

/**
 * 8.2.0 — the same seal with the target directory given explicitly, so a
 * thumbnail can be built for an ALREADY encrypted entry: the source is the
 * small decrypted display JPEG (in the cache dir) and the target is the vault
 * directory the entry lives in. Without it the backfill in
 * services/vaultThumbs had nowhere to write (the source's own directory is
 * the cache dir, which is wiped).
 */
export async function writeEncryptedThumbInto(
  sourceUri: string,
  targetDirUri: string,
  entryFinalName: string,
): Promise<boolean> {
  const dirUri = targetDirUri;
  const target = new File(dirUri, thumbNameOf(entryFinalName));
  try {
    const rendered = await manipulateAsync(sourceUri, [{ resize: { width: THUMB_WIDTH_PX } }], {
      compress: 0.7,
      format: SaveFormat.JPEG,
    });
    try {
      const plain = await new File(rendered.uri).bytes();
      const temp = new File(dirUri, `${target.name}.tmp`);
      if (!createEmptyFile(temp.uri)) {
        throw new Error(`the thumb temp could not be created: ${temp.uri}`);
      }
      await temp.write(await encryptBytes(plain));
      if (!temp.exists || !hasVaultMagic(await temp.bytes())) {
        throw new Error('thumb ciphertext verify failed');
      }
      promoteWithinFolder(temp.uri, target.uri);
    } finally {
      try {
        const leftover = new File(rendered.uri);
        if (leftover.exists) {
          leftover.delete();
        }
      } catch {
        /* best effort */
      }
    }
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[vaultCrypto] thumb failed: ${(error as Error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/**
 * v5.5 — decrypted data-URI LRU: the vault grid decrypts the same
 * thumbnails over and over while scrolling, and the fullscreen viewer
 * re-decrypts the photo on every open — each miss costs a full file read +
 * AES-GCM + base64. A byte-budgeted cache (~24 MB of strings) keeps the
 * hot ones in memory; entries leave on delete (evictDecryptedUri) and by
 * LRU pressure. Plaintext passthrough is not cached (the file uri is
 * already free to use).
 */
const DECRYPTED_URI_CACHE_BYTES = 24 * 1024 * 1024;
const decryptedUriCache = new ByteBudgetLru(DECRYPTED_URI_CACHE_BYTES);

/**
 * Decrypts an encrypted vault file straight to an in-memory data URI for
 * <Image> (grid thumbnails + the fullscreen viewer — plaintext NEVER hits
 * the disk). Plaintext entries pass through with their file uri. v5.5:
 * results are served from the LRU when hot.
 */
export async function decryptToDataUri(uri: string): Promise<string> {
  const cached = decryptedUriCache.get(uri);
  if (cached !== null) {
    return cached;
  }
  const name = uri.slice(uri.lastIndexOf('/') + 1);
  if (!isEncryptedName(name)) {
    return uri;
  }
  const plain = await decryptBytes(await new File(uri).bytes());
  const dataUri = `data:${imageMimeFor(displayNameOf(name))};base64,${bytesToBase64(plain)}`;
  decryptedUriCache.put(uri, dataUri);
  return dataUri;
}

/**
 * v5.5 — drops one entry (and its encrypted-thumbnail sibling) from the
 * decrypted cache. Called when a vault file is deleted: the plaintext must
 * not outlive its ciphertext on the device.
 */
export function evictDecryptedUri(uri: string): void {
  decryptedUriCache.delete(uri);
  decryptedUriCache.delete(thumbUriFor(uri));
  // v6.2 — the display-file cache must follow (the decrypted photo file
  // would otherwise outlive its ciphertext).
  evictDisplayFile(uri);
}

/** v5.5 — drops every decrypted uri (lock teardown / diagnostics). */
const decryptedClearListeners = new Set<() => void>();
/** Other in-memory plaintext caches (encrypted video thumbs) join the wipe. */
export function onDecryptedCacheClear(cb: () => void): void {
  decryptedClearListeners.add(cb);
}

export function clearDecryptedUriCache(): void {
  decryptedUriCache.clear();
  for (const cb of [...decryptedClearListeners]) {
    cb();
  }
  // v6.2 — engaging the lock also wipes the on-disk display cache.
  purgeViewerDisplayCache();
}

// ── v6.2 — the FILE-BASED display pipeline ─────────────────────────────────
//
// The v6.1 viewer decrypted every photo straight to a base64 DATA URI: a
// multi-megabyte string through the JS bridge, then a FULL-RESOLUTION
// bitmap decode by Fresco — on a modern phone camera that is 5-10 s of
// string churn and a 48-200 MB bitmap per photo. Opening was slow and a
// fast flip could OOM the process outright (the app died mid-swipe).
//
// The new path: decrypt → plaintext temp file in the app-private cache →
// downsample to the target width with the native image manipulator →
// hand <Image> a SMALL file uri. Bitmaps cap at screen size (~6 MB), the
// bridge never sees a base64 blob, and flips are instant. The cache dir
// lives under Paths.cache (app-private, OS-purgeable) and is wiped on
// viewer close, on backgrounding and whenever the lock engages.

/** The dedicated cache directory for decrypted-and-downsampled display files. */
const displayCacheDir = new Directory(Paths.cache, 'viewer-display');

/** entry uri → display file uri (bounded; the files are small). */
const displayFileCache = new Map<string, string>();
const DISPLAY_FILE_CACHE_MAX = 12;

/** In-flight renders: parallel calls for the same uri share one promise. */
const displayInFlight = new Map<string, Promise<string>>();

/** H-14 (تقرير المرحلة 6) — the cache key: uri + the BUCKETED target width.
 *  The old key was the bare uri, so the grid's 480px fallback render
 *  poisoned the entry for the fullscreen viewer (window-width) — the
 *  viewer displayed the blurry 480px file and a rotation re-used the
 *  pre-rotation render. 320 is the floor renderDisplayFile already uses. */
function displayCacheKey(uri: string, targetWidth: number): string {
  return `${uri}@${Math.max(320, Math.round(targetWidth))}`;
}

/** H-08 (تقرير المرحلة 6) — cache GENERATION. `purgeViewerDisplayCache`
 *  bumps it, so a render that was still in flight when the wipe ran fails
 *  its generation check afterwards and its plaintext file is deleted
 *  instead of silently repopulating the just-purged cache. */
let displayCacheGen = 0;

/** Render + seal one display file for `uri`. Returns its file uri. */
async function renderDisplayFile(uri: string, targetWidth: number): Promise<string> {
  const plain = await decryptBytes(await new File(uri).bytes());
  const display = displayNameOf(uri.slice(uri.lastIndexOf('/') + 1));
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  ensureDisplayDir();
  const plainFile = new File(displayCacheDir, `p-${stamp}-${display}`);
  await plainFile.write(plain);
  if (shouldDownsample(plain.length)) {
    // A camera photo (multi-MB): shrink to the target width natively —
    // inSampleSize decoding keeps the peak memory tiny and the displayed
    // bitmap caps at screen size. JPEG q0.9 keeps zoom crisp.
    try {
      const rendered = await manipulateAsync(
        plainFile.uri,
        [{ resize: { width: Math.max(320, Math.round(targetWidth)) } }],
        { compress: 0.9, format: SaveFormat.JPEG },
      );
      if (new File(rendered.uri).exists) {
        // The small JPEG is the display file — the plaintext temp goes now.
        safeDelete(plainFile.uri);
        return rendered.uri;
      }
      safeDelete(rendered.uri);
    } catch {
      /* manipulator failed — show the plaintext file itself */
    }
  }
  // Small image (or the manipulator failed): the plaintext temp file IS
  // the display file — no re-encode, no upscaling.
  return plainFile.uri;
}

/** Best-effort delete, silent. */
function safeDelete(uri: string): void {
  try {
    const f = new File(uri);
    if (f.exists) {
      f.delete();
    }
  } catch {
    /* best effort */
  }
}

function ensureDisplayDir(): void {
  try {
    if (!displayCacheDir.exists) {
      displayCacheDir.create();
    }
  } catch {
    /* best effort — renderDisplayFile will fail loudly downstream */
  }
}

/** Deletes one entry's display file (delete/evict path). H-14 — every
 *  cached WIDTH of the uri goes (the keys are `uri@width`). */
function evictDisplayFile(uri: string): void {
  const prefix = `${uri}@`;
  for (const key of Array.from(displayFileCache.keys())) {
    if (key !== uri && !key.startsWith(prefix)) {
      continue;
    }
    const file = displayFileCache.get(key);
    displayFileCache.delete(key);
    if (file != null) {
      safeDelete(file);
    }
  }
}

/**
 * v6.2 — decrypts a vault photo into a SMALL display file (screen-width
 * JPEG, or the plaintext itself when it is already tiny) and returns its
 * file uri. This is what the fullscreen viewer shows — instant loads, no
 * multi-MB base64 strings, no full-res bitmaps.
 */
export async function decryptToDisplayUri(uri: string, targetWidth: number): Promise<string> {
  // H-14 — width-aware key: the 480px thumb render and the window-width
  // viewer render are SEPARATE cache entries now.
  const key = displayCacheKey(uri, targetWidth);
  const cached = displayFileCache.get(key);
  if (cached != null) {
    // LRU touch.
    displayFileCache.delete(key);
    displayFileCache.set(key, cached);
    return cached;
  }
  const name = uri.slice(uri.lastIndexOf('/') + 1);
  if (!isEncryptedName(name)) {
    return uri; // plaintext entry — the file uri is directly usable
  }
  // Share one render across parallel callers (open + prefetch together).
  let render = displayInFlight.get(key);
  if (render == null) {
    render = renderDisplayFile(uri, targetWidth).finally(() => {
      displayInFlight.delete(key);
    });
    displayInFlight.set(key, render);
  }
  // H-08 — remember which cache generation this render belongs to; a purge
  // that ran while we waited must invalidate the result.
  const gen = displayCacheGen;
  const file = await render;
  if (gen !== displayCacheGen) {
    // The wipe ran mid-render: this plaintext file must NOT outlive it.
    safeDelete(file);
    displayFileCache.delete(key);
    throw new Error('display cache purged during render');
  }
  while (displayFileCache.size >= DISPLAY_FILE_CACHE_MAX) {
    // H-14 — the LRU drop is per-ENTRY (one width), not per-uri.
    const oldest = displayFileCache.keys().next().value;
    if (oldest == null) {
      break;
    }
    const oldestFile = displayFileCache.get(oldest);
    displayFileCache.delete(oldest);
    if (oldestFile != null) {
      safeDelete(oldestFile);
    }
  }
  displayFileCache.set(key, file);
  return file;
}

/** v6.2 — wipes the whole display-file cache (files + map). Safe anytime.
 *  H-08 — also bumps the cache generation: renders still in flight fail
 *  their check and delete their own plaintext instead of repopulating the
 *  cache the moment this wipe returns. */
export function purgeViewerDisplayCache(): void {
  displayCacheGen += 1;
  // Joins on the OLD generation are doomed — new callers start fresh.
  displayInFlight.clear();
  for (const file of displayFileCache.values()) {
    safeDelete(file);
  }
  displayFileCache.clear();
  try {
    if (displayCacheDir.exists) {
      // Crash leftovers from a previous run (files we lost track of).
      displayCacheDir.delete();
    }
  } catch {
    /* best effort */
  }
}

/**
 * H-10 (تقرير المرحلة 6) — the DEDICATED temp directory for decrypted
 * plaintext files (share sheet / open-with / gallery export). The old code
 * dropped `myreels-tmp-*` files directly into Paths.cache, where a crash or
 * a force-kill left plaintext sitting FOREVER (nothing swept that prefix).
 * Everything in here is wiped at boot (age 0) and age-swept (5 min) every
 * time the app backgrounds — see sweepVaultTempFiles.
 */
const vaultTmpDirName = 'myreels-vault-tmp';
const vaultTmpDir = new Directory(Paths.cache, vaultTmpDirName);

/** Full-review fix 4 — the video share path drops its decrypted copy here
 *  too (services/videoCrypto.decryptVideoForShare): the age-gated sweep
 *  above owns it, never a finally. */
export const VAULT_TMP_DIR_NAME = vaultTmpDirName;

function ensureVaultTmpDir(): void {
  try {
    if (!vaultTmpDir.exists) {
      vaultTmpDir.create();
    }
  } catch {
    /* best effort — the write below fails loudly if the dir is unusable */
  }
}

/**
 * Decrypts an encrypted vault file into a plaintext TEMP file inside the
 * dedicated `myreels-vault-tmp` cache dir (app-private, OS-purgeable) for
 * the ONE case where the system needs a real file: the share sheet /
 * gallery export. The sweep (boot wipe + age-gated background sweep) owns
 * the file's lifetime; callers may delete it earlier when the consumer has
 * provably finished (see exportVaultEntryToGallery).
 */
export async function decryptToTempFile(uri: string): Promise<string> {
  const name = uri.slice(uri.lastIndexOf('/') + 1);
  if (!isEncryptedName(name)) {
    return uri;
  }
  const plain = await decryptBytes(await new File(uri).bytes());
  const display = displayNameOf(name);
  ensureVaultTmpDir();
  const temp = new File(vaultTmpDir, `myreels-tmp-${Date.now()}-${display}`);
  await temp.write(plain);
  return temp.uri;
}

/** Deletes a temp file produced by decryptToTempFile (best effort). */
export function deleteTempFile(uri: string): void {
  try {
    const f = new File(uri);
    if (f.exists && f.uri.startsWith(`${Paths.cache.uri}/`)) {
      f.delete();
    }
  } catch {
    /* best effort */
  }
}

/**
 * H-10 — deletes vault temp files older than `maxAgeMs`:
 *  - everything inside `myreels-vault-tmp` (crash leftovers, finished
 *    share sheets), and
 *  - LEGACY `myreels-tmp-*` files that pre-fix versions dropped directly
 *    into Paths.cache (they used to stay forever).
 * Boot calls it with 0 (wipe all — nothing is in flight); the background
 * listener calls it with the 5-minute default so an in-flight share (its
 * receiver may still be reading) is never yanked. Best effort, silent.
 */
export function sweepVaultTempFiles(maxAgeMs: number = 5 * 60_000): void {
  const now = Date.now();
  const sweepDir = (dir: Directory, prefix: string | null): void => {
    try {
      if (!dir.exists) {
        return;
      }
      for (const item of dir.list()) {
        if (!(item instanceof File)) {
          continue;
        }
        if (prefix != null && !item.name.startsWith(prefix)) {
          continue;
        }
        try {
          const mtime = item.modificationTime ?? item.creationTime ?? 0;
          if (now - mtime >= maxAgeMs) {
            item.delete();
          }
        } catch {
          /* stat failed — leave it alone */
        }
      }
    } catch {
      /* best effort */
    }
  };
  sweepDir(new Directory(Paths.cache, vaultTmpDirName), null);
  sweepDir(new Directory(Paths.cache), 'myreels-tmp-');
  // Leftover PLAINTEXT THUMBNAILER frames: expo-video-thumbnails writes its
  // raw frame into cache/VideoThumbnails and the resize pass into
  // cache/ImageManipulator. The encrypted-thumb flow deletes its temps in a
  // finally, but a crash / force-kill between frame and cleanup leaves a
  // plaintext frame of a possibly-ENCRYPTED video in the cache. The photo
  // viewer's display files also pass through ImageManipulator, but every
  // call site purges that live cache BEFORE this sweep (boot and background
  // both run purgeViewerDisplayCache / clearDecryptedUriCache first), so
  // only dead files meet the age gate.
  sweepDir(new Directory(Paths.cache, 'VideoThumbnails'), null);
  sweepDir(new Directory(Paths.cache, 'ImageManipulator'), null);
  // A-22 — a process death between a seal's temp.write and temp.move leaves
  // `<name>.mrlc.tmp` INSIDE the vault directory forever (the graceful
  // catch deletes it, but a kill cannot run a catch). Sweep those too, with
  // the same age gate so an in-flight seal is never yanked.
  sweepStaleVaultTemps(new Directory(Paths.document, vaultDirName('images')), maxAgeMs);
  sweepStaleVaultTemps(new Directory(Paths.document, 'myreels-vault-files'), maxAgeMs);
}

/**
 * The 6-minute after-share timer sweeps ONLY the share/vault temp dir. The
 * general sweep above also ages out the VideoThumbnails / ImageManipulator
 * caches, which is only safe after the caller purges the live viewer caches
 * (boot and background both do) — the timer has no viewer context, so it
 * must never touch those (a photo in an open viewer would go blank).
 */
export function sweepShareTempFiles(maxAgeMs: number = 5 * 60_000): void {
  const now = Date.now();
  try {
    const dir = new Directory(Paths.cache, vaultTmpDirName);
    if (!dir.exists) {
      return;
    }
    for (const item of dir.list()) {
      if (!(item instanceof File)) {
        continue;
      }
      try {
        const mtime = item.modificationTime ?? item.creationTime ?? 0;
        if (now - mtime >= maxAgeMs) {
          item.delete();
        }
      } catch {
        /* stat failed — leave it alone */
      }
    }
  } catch {
    /* best effort, silent */
  }
}

/** The sibling encrypted-thumbnail uri of a vault entry uri (pure path math). */
export function thumbUriFor(entryUri: string): string {
  const dir = entryUri.slice(0, entryUri.lastIndexOf('/'));
  return `${dir}/${thumbNameOf(entryUri.slice(entryUri.lastIndexOf('/') + 1))}`;
}

/**
 * Migrates a vault area to encrypted-at-rest: every plaintext entry (no
 * .mrlc suffix) is encrypted in place (images also get an encrypted
 * thumbnail first). Over-cap files stay plaintext and are counted in
 * `skipped`. Safe to run repeatedly — it is a no-op when nothing is left.
 */
export async function migrateVaultToEncrypted(
  kind: VaultKind,
  onProgress?: (done: number, total: number) => void,
): Promise<{ encrypted: number; failed: number; skipped: number }> {
  const outcome = { encrypted: 0, failed: 0, skipped: 0 };
  const dir = new Directory(Paths.document, vaultDirName(kind));
  if (!dir.exists) {
    return outcome;
  }
  // v5.7 — interrupted runs used to leave `.mrlc.tmp` / `.thumb.mrlc.tmp`
  // files behind FOREVER (filtered out of listings and migration, but never
  // deleted). Anything older than the grace window is a crashed run's
  // leftover: sweep it while we are here anyway.
  sweepStaleVaultTemps(dir);
  const plainFiles: File[] = [];
  for (const item of dir.list()) {
    if (
      item instanceof File &&
      !item.name.endsWith(ENCRYPTED_SUFFIX) &&
      !item.name.endsWith('.tmp')
    ) {
      plainFiles.push(item);
    }
  }
  const total = plainFiles.length;
  for (let i = 0; i < total; i += 1) {
    const file = plainFiles[i];
    try {
      if (kind === 'images') {
        await writeEncryptedThumb(file.uri, encryptedNameOf(file.name));
      }
      const finalUri = await encryptVaultFileAt(file.uri);
      if (finalUri == null) {
        outcome.skipped += 1; // over the cap — stays sandboxed plaintext
      } else {
        outcome.encrypted += 1;
      }
    } catch (error) {
      outcome.failed += 1;
      appendErrorLog({
        message: `[vaultCrypto] migrate ${file.name} failed: ${(error as Error).message}`,
        at: Date.now(),
      });
    }
    onProgress?.(i + 1, total);
  }
  return outcome;
}

/** v5.7 — deletes `*.tmp` files older than the grace window from a vault
 *  directory (best effort, silent). In-flight writes are younger than the
 *  window and stay untouched. */
const STALE_TMP_GRACE_MS = 60_000;
function sweepStaleVaultTemps(dir: Directory, maxAgeMs: number = STALE_TMP_GRACE_MS): void {
  try {
    const now = Date.now();
    for (const item of dir.list()) {
      if (item instanceof File && item.name.endsWith('.tmp')) {
        try {
          const mtime = item.modificationTime ?? item.creationTime ?? 0;
          if (now - mtime > maxAgeMs) {
            item.delete();
          }
        } catch {
          /* stat failed — leave it alone */
        }
      }
    }
  } catch {
    /* best effort */
  }
}

/** Prompt 6 — the same Keystore-held master key, for the video engine. */
export function getVaultMasterKey(): Promise<Uint8Array> {
  return getMasterKey();
}

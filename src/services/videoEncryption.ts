import { File } from 'expo-file-system';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import { getSetting, setSetting } from '../data/settingsRepo';
import {
  DEFAULT_ENCRYPT_LIMIT_BYTES,
  ENCRYPTED_VIDEO_SUFFIX,
  ENCRYPT_LIMIT_CHOICES_BYTES,
  shouldAutoEncrypt,
} from '../domain/videoCrypto';
import { buildOpaqueEncryptedFilename } from '../domain/storageRoot';
import { areaFromUri } from '../domain/trash';
import { toError } from '../domain/toError';
import { appendErrorLog } from '../ui/errorLog';
import { onVideosHidden, useLibraryStore } from '../state/libraryStore';
import { useUiStore } from '../state/uiStore';
import { strings } from '../ui/strings.ar';
import { deletePrivateFile, externalVideoDir } from './privateStore';
import { holdFile } from './originalHold';
import { dropThumbnail } from './thumbnails';
import { dropEncryptedThumb, makeEncryptedThumb, sweepEncryptedThumbs } from './encryptedThumbs';
import { decryptVideoFile, encryptVideoFile } from './videoCrypto';

/**
 * Prompt 6 — auto-encryption of app-only videos at or under the user's limit.
 *
 * Order (no-loss guarantee): thumbnail kept -> encrypt to .part -> verify
 * byte-for-byte against the original -> rename -> the DB row is switched ONLY
 * if it still points at the original file -> the original is PARKED in the
 * hold folder immediately after the switch (deleted only by the hold sweep).
 * Any failure leaves the original and the row untouched.
 */

const ENCRYPT_LIMIT_KEY = 'video_encrypt_limit_bytes';

export async function getEncryptLimit(): Promise<number> {
  const db = await openDatabase();
  const raw = Number(await getSetting(db, ENCRYPT_LIMIT_KEY));
  return (ENCRYPT_LIMIT_CHOICES_BYTES as readonly number[]).includes(raw)
    ? raw
    : DEFAULT_ENCRYPT_LIMIT_BYTES;
}

export async function setEncryptLimit(bytes: number): Promise<void> {
  if (!(ENCRYPT_LIMIT_CHOICES_BYTES as readonly number[]).includes(bytes)) {
    return;
  }
  const db = await openDatabase();
  await setSetting(db, ENCRYPT_LIMIT_KEY, String(bytes));
}

const AUTO_ENCRYPT_KEY = 'auto_encrypt_enabled';

/** Boot-time sweep of app-only videos: still OFF unless the user turned it on. */
export async function getAutoEncryptEnabled(): Promise<boolean> {
  try {
    const db = await openDatabase();
    return (await getSetting(db, AUTO_ENCRYPT_KEY)) === '1';
  } catch {
    return false;
  }
}

const HIDDEN_ENCRYPT_KEY = 'hidden_encrypt_enabled';

/**
 * Encrypt a video as part of hiding it. OFF unless he turns it on.
 *
 * 8.2.0 — the branch shipped this ON by default; he asked for it to be merged
 * WITHOUT changing how the app behaves today, so an untouched install hides
 * exactly as before and encrypts nothing until he flips the toggle himself.
 * The scope stays what was approved: NEWLY hidden videos only, no migration
 * and no re-encryption of anything already in the library — which is also why
 * this is a separate setting from the boot sweep above (flipping THAT default
 * would encrypt the existing app-only library).
 */
export async function getHiddenEncryptEnabled(): Promise<boolean> {
  try {
    const db = await openDatabase();
    const raw = await getSetting(db, HIDDEN_ENCRYPT_KEY);
    return raw === null ? false : raw === '1';
  } catch {
    // A dead DB cannot encrypt anyway; report off rather than pretend.
    return false;
  }
}

export async function setHiddenEncryptEnabled(on: boolean): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, HIDDEN_ENCRYPT_KEY, on ? '1' : '0');
}

export async function setAutoEncryptEnabled(on: boolean): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, AUTO_ENCRYPT_KEY, on ? '1' : '0');
}

type EncryptOutcome = 'ok' | 'skipped' | 'changed' | 'no-space' | 'cancelled' | 'error';

function encryptedTarget(uri: string): string {
  const base = uri.replace(/\.[^./]+$/, '');
  return `${base}${ENCRYPTED_VIDEO_SUFFIX}`;
}

/**
 * 8.3.0 — where a NEWLY encrypted video is written.
 *
 * After the migration the target root is the shared volume: the blob is written
 * straight into `.sys_data_01/<v|p>/` with an opaque name (the original title
 * is not authenticated in the MRLV header, so it must never reach the shared
 * volume). Before that — and whenever the grant or the folder is missing — the
 * file is written next to its plaintext original in the sandbox, exactly as
 * before.
 */
async function encryptedDestination(row: { id: string; uri: string }): Promise<string> {
  const dir = await externalVideoDir(areaFromUri(row.uri));
  if (!dir) {
    return encryptedTarget(row.uri);
  }
  const name = buildOpaqueEncryptedFilename(row.id, ENCRYPTED_VIDEO_SUFFIX);
  let candidate = new File(dir, name);
  if (candidate.exists) {
    candidate = new File(
      dir,
      buildOpaqueEncryptedFilename(`${row.id}-${Date.now()}`, ENCRYPTED_VIDEO_SUFFIX),
    );
  }
  return candidate.uri;
}

/** Encrypts one row's file. `force` ignores the size limit (manual mode). */
export async function encryptVideoRow(
  id: string,
  options?: { onProgress?: (done: number, total: number) => void; shouldCancel?: () => boolean },
): Promise<EncryptOutcome> {
  try {
    const db = await openDatabase();
    const row = await videosRepo.getVideoById(db, id);
    if (!row || row.storage !== 'private' || row.is_encrypted === 1 || row.is_missing === 1) {
      return 'skipped';
    }
    const oldUri = row.uri;
    const dst = await encryptedDestination(row);
    const result = await encryptVideoFile(oldUri, dst, options);
    if (!result.ok) {
      return result.reason === 'key-unavailable' ? 'error' : result.reason;
    }
    // Never touch the original unless the encrypted file is really on disk.
    if (!new File(dst).exists) {
      appendErrorLog({
        message: '[videoEncryption] encrypted file missing after encrypt',
        at: Date.now(),
      });
      return 'error';
    }
    let switched = false;
    try {
      switched = await videosRepo.markEncrypted(db, id, { oldUri, newUri: dst });
    } catch (error) {
      deletePrivateFile(dst);
      throw error;
    }
    if (!switched) {
      deletePrivateFile(dst); // the row moved/was deleted meanwhile: original stays
      return 'changed';
    }
    const videos = new Map(useLibraryStore.getState().videos);
    const current = videos.get(id);
    if (current) {
      videos.set(id, { ...current, uri: dst, is_encrypted: 1 });
      useLibraryStore.setState({ videos });
    }
    // No plaintext trace: any cached thumbnail of this video goes with the
    // encryption (older builds generated one right before encrypting; the
    // grid now shows the lock placeholder for encrypted rows).
    dropThumbnail(id);
    // PARK FIRST, right after the row switch: the plaintext original must
    // not sit outside the hold folder while a thumbnail is built (a kill in
    // that window used to leave it exposed until the orphan sweep). The
    // original is PARKED (never deleted here); if parking fails it simply
    // stays where it is (the orphan sweep also parks, never deletes).
    const parkedUri = holdFile(oldUri, id);
    // A thumbnail stored ENCRYPTED (memory-only when shown) so folders still
    // show a frame, made from the parked copy (or the still-in-place
    // original when parking failed). Best effort: a failure just leaves the
    // lock placeholder. makeEncryptedThumb swallows its own errors (returns
    // false); the try/catch is defensive honesty — the row IS encrypted at
    // this point, so a thumbnail throw must NEVER surface as an 'error'
    // outcome the drain would count as "not encrypted".
    try {
      await makeEncryptedThumb(id, parkedUri ?? oldUri);
    } catch (error) {
      appendErrorLog({
        message: `[videoEncryption] thumbnail after encrypt threw for ${id}: ${toError(error).message}`,
        at: Date.now(),
      });
    }
    return 'ok';
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[videoEncryption] ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    return 'error';
  }
}

/** Manual reverse (prompt 7): encrypted file -> plain file, row switched back.
 *  Same guarantees: every GCM tag verified, row switched only if it still
 *  points at the encrypted file, the encrypted file deleted LAST. */
export async function decryptVideoRow(
  id: string,
  options?: { onProgress?: (done: number, total: number) => void; shouldCancel?: () => boolean },
): Promise<EncryptOutcome> {
  try {
    const db = await openDatabase();
    const row = await videosRepo.getVideoById(db, id);
    if (!row || row.storage !== 'private' || row.is_encrypted !== 1 || row.is_missing === 1) {
      return 'skipped';
    }
    const oldUri = row.uri;
    const base = oldUri.replace(/\.[^./]+$/, '');
    const ext = /\.[A-Za-z0-9]{2,4}$/.exec(row.filename)?.[0] ?? '.mp4';
    let dst = `${base}${ext}`;
    if (new File(dst).exists) {
      dst = `${base}-${Date.now()}${ext}`;
    }
    const result = await decryptVideoFile(oldUri, dst, options);
    if (!result.ok) {
      return result.reason === 'key-unavailable' ? 'error' : result.reason;
    }
    if (!new File(dst).exists) {
      appendErrorLog({
        message: '[videoEncryption] plain file missing after decrypt',
        at: Date.now(),
      });
      return 'error';
    }
    let switched = false;
    try {
      switched = await videosRepo.markDecrypted(db, id, { oldUri, newUri: dst });
    } catch (error) {
      deletePrivateFile(dst);
      throw error;
    }
    if (!switched) {
      deletePrivateFile(dst);
      return 'changed';
    }
    const videos = new Map(useLibraryStore.getState().videos);
    const current = videos.get(id);
    if (current) {
      videos.set(id, { ...current, uri: dst, is_encrypted: 0 });
      useLibraryStore.setState({ videos });
    }
    dropEncryptedThumb(id); // plain again: the normal thumbnail path takes over
    holdFile(oldUri, id); // parked, not deleted
    return 'ok';
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[videoEncryption] ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    return 'error';
  }
}

let sweeping = false;

/** Encrypts every app-only video under the limit. Sequential, re-entrancy safe. */
export type SweepResult = {
  encrypted: number;
  failed: number;
  /** The sweep stopped because the device ran out of space. */
  noSpace: boolean;
  /** App-only videos above the size limit (left unencrypted on purpose). */
  skippedLarge: number;
  /** App-only videos that were already encrypted. */
  alreadyEncrypted: number;
};

export async function autoEncryptSweep(): Promise<SweepResult> {
  const out: SweepResult = {
    encrypted: 0,
    failed: 0,
    noSpace: false,
    skippedLarge: 0,
    alreadyEncrypted: 0,
  };
  if (sweeping) {
    return out;
  }
  sweeping = true;
  try {
    const limit = await getEncryptLimit();
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    for (const row of rows) {
      if (
        row.storage !== 'private' ||
        row.is_private !== 1 ||
        row.is_hidden === 1 ||
        row.is_missing === 1
      ) {
        continue;
      }
      if (row.is_encrypted === 1) {
        out.alreadyEncrypted += 1;
        continue;
      }
      let size: number | null = null;
      try {
        size = new File(row.uri).size ?? null;
      } catch {
        size = null;
      }
      if (!shouldAutoEncrypt(size, limit)) {
        out.skippedLarge += 1;
        continue;
      }
      const outcome = await encryptVideoRow(row.id);
      if (outcome === 'ok') {
        out.encrypted += 1;
      } else if (outcome === 'no-space' || outcome === 'error') {
        out.failed += 1;
        if (outcome === 'no-space') {
          out.noSpace = true;
          break; // no point trying the rest
        }
      }
    }
  } finally {
    sweeping = false;
  }
  return out;
}

/**
 * Pending encrypt-on-hide ids. Persisted (JSON array in settings) so a kill
 * mid-pass never loses them: the boot pass (resumeHiddenEncryptQueue) reads
 * ONLY this list, which is how old media stays untouched - the pass can
 * never reach anything that was not hidden while the feature was on.
 */
const PENDING_HIDDEN_KEY = 'hidden_encrypt_pending_ids';
const pendingHiddenIds = new Set<string>();
let drainingHidden = false;
let hiddenDrainAgain = false;

async function loadPendingHiddenIds(): Promise<void> {
  try {
    const db = await openDatabase();
    const raw = await getSetting(db, PENDING_HIDDEN_KEY);
    if (!raw) {
      return;
    }
    for (const id of JSON.parse(raw) as string[]) {
      pendingHiddenIds.add(id);
    }
  } catch {
    // An unreadable queue starts this run empty; the persisted copy stands.
  }
}

async function persistPendingHiddenIds(): Promise<void> {
  try {
    const db = await openDatabase();
    await setSetting(db, PENDING_HIDDEN_KEY, JSON.stringify([...pendingHiddenIds]));
  } catch {
    // The next enqueue re-persists; worst case a boot retries a finished id
    // and encryptVideoRow skips it as already-encrypted. Never a data risk.
  }
}

/**
 * Encryption default change — videos hidden from now on are encrypted as
 * part of the hide itself. Uses the same chunked engine as everything else
 * (.part -> byte-verify -> row switch -> original PARKED, never deleted
 * here), so a huge file streams chunk by chunk and a mid-way failure leaves
 * the original untouched. Respects the user's size limit: an over-limit
 * video is hidden but left unencrypted with a toast, never attempted and
 * failed halfway. Only videos hidden AFTER this change are covered; the
 * sweep below still skips already-hidden rows, so nothing old is migrated.
 *
 * Drain-until-empty: a hide that lands while a pass is running is queued
 * into the same set (the pass picks it up; hiddenDrainAgain closes the
 * window between the loop ending and the flag clearing), and a failed id
 * STAYS queued for the next pass. Nothing is silently dropped.
 */
async function drainHiddenEncryptQueue(): Promise<void> {
  if (drainingHidden) {
    hiddenDrainAgain = true;
    return;
  }
  drainingHidden = true;
  let encrypted = 0;
  let skippedLarge = 0;
  let failed = 0;
  let noSpace = false;
  try {
    do {
      hiddenDrainAgain = false;
      await loadPendingHiddenIds();
      if (!useLibraryStore.getState().hydrated) {
        // Review: before hydration the store has no rows, so the !row check
        // below would throw ids away as "gone" when they are just not loaded.
        // Leave the whole queue for the post-hydration boot pass.
        break;
      }
      const limit = await getEncryptLimit();
      const attempted = new Set<string>();
      for (;;) {
        // Re-checked per item, not once per pass: turning the toggle off
        // mid-run stops the rest NOW instead of after the current batch.
        if (!(await getHiddenEncryptEnabled())) {
          break; // everything left stays queued for later
        }
        const id = [...pendingHiddenIds].find((x) => !attempted.has(x));
        if (id === undefined) {
          break;
        }
        attempted.add(id);
        const row = useLibraryStore.getState().videos.get(id);
        if (
          !row ||
          row.storage !== 'private' ||
          row.is_hidden !== 1 ||
          row.is_encrypted === 1 ||
          row.is_missing === 1
        ) {
          // Gone, unhidden, or finished elsewhere: leave the queue cleanly.
          pendingHiddenIds.delete(id);
          await persistPendingHiddenIds();
          continue;
        }
        let size: number | null = null;
        try {
          size = new File(row.uri).size ?? null;
        } catch {
          size = null;
        }
        if (!shouldAutoEncrypt(size, limit)) {
          skippedLarge += 1;
          pendingHiddenIds.delete(id);
          await persistPendingHiddenIds();
          continue;
        }
        const outcome = await encryptVideoRow(id);
        if (outcome === 'ok') {
          encrypted += 1;
          pendingHiddenIds.delete(id);
          await persistPendingHiddenIds();
        } else if (outcome === 'changed' || outcome === 'skipped') {
          pendingHiddenIds.delete(id);
          await persistPendingHiddenIds();
        } else {
          // error / no-space: STAYS queued so a later pass retries it.
          failed += 1;
          if (outcome === 'no-space') {
            noSpace = true;
            break; // no point trying the rest
          }
        }
      }
    } while (hiddenDrainAgain);
  } finally {
    drainingHidden = false;
  }
  const showToast = useUiStore.getState().showToast;
  if (encrypted > 0) {
    showToast(strings.hiddenEncryptedToast.replace('%1', String(encrypted)));
  }
  if (skippedLarge > 0) {
    showToast(strings.hiddenEncryptSkippedToast.replace('%1', String(skippedLarge)));
  }
  if (noSpace) {
    showToast(strings.encryptionNoSpaceToast);
  } else if (failed > 0) {
    // Names exactly how many were left unencrypted; they stay queued.
    showToast(strings.hiddenEncryptFailedToast.replace('%1', String(failed)));
  }
}

/** Enqueue freshly hidden ids and drain. The hide listener calls this. */
export async function encryptNewlyHiddenVideos(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  // Review: hiding while the toggle is OFF must not queue. The settings copy
  // says hiding then moves the video without encryption, so a later toggle-on
  // must not encrypt it retroactively. The queue is only for failures and
  // no-space from passes that ran while the feature was ON.
  if (!(await getHiddenEncryptEnabled())) {
    return;
  }
  await loadPendingHiddenIds();
  for (const id of ids) {
    pendingHiddenIds.add(id);
  }
  await persistPendingHiddenIds();
  await drainHiddenEncryptQueue();
}

/**
 * Boot pass: finish ids persisted by an interrupted pass. Reads ONLY the
 * persisted queue — it can never touch anything not hidden while the
 * feature was on, so no existing media is ever migrated. Also the right
 * call when the user turns the toggle back on.
 */
export async function resumeHiddenEncryptQueue(): Promise<void> {
  await drainHiddenEncryptQueue();
}

// Subscribed at module scope: the hide itself triggers the encryption pass.
onVideosHidden((ids) => {
  void encryptNewlyHiddenVideos(ids);
});

/**
 * Boot-time, idempotent, silent: delete cached thumbnails of encrypted rows.
 * Builds before the no-plaintext-trace rule generated a grid thumbnail right
 * before encrypting; those frames must not stay in the cache. Safe to run
 * every launch (dropThumbnail is a no-op when nothing is cached).
 */
export async function purgeEncryptedThumbnails(): Promise<number> {
  try {
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    let purged = 0;
    const encryptedIds = new Set<string>();
    for (const row of rows) {
      if (row.is_encrypted === 1) {
        encryptedIds.add(row.id);
        if (dropThumbnail(row.id)) {
          purged += 1;
        }
      }
    }
    // encrypted thumbs of videos that are gone or were decrypted back
    sweepEncryptedThumbs(encryptedIds);
    return purged;
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[videoEncryption] thumbnail purge: ${err.message}`,
      at: Date.now(),
    });
    return 0;
  }
}

import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import * as trashRepo from '../data/trashRepo';
import { decideHeld, decodeHeldId, heldFileName, heldIdFor, parseHeldName } from '../domain/originalHold';
import { ENCRYPTED_VIDEO_SUFFIX } from '../domain/videoCrypto';
import {
  classifyHeld,
  isDeletable,
  orphanVideoId,
  type HeldProof,
  type HeldState,
} from '../domain/heldReview';
import { toError } from '../domain/toError';
import { verifyEncryptedMatchesPlain } from './videoCrypto';
import { appendErrorLog } from '../ui/errorLog';
import { useLibraryStore } from '../state/libraryStore';
import { isDecoySession } from '../state/decoyStore';
import { getMigrationState } from './storageSettings';

const HOLD_DIR = 'myreels-hold';

function holdDir(create: boolean): Directory | null {
  const dir = new Directory(Paths.document, HOLD_DIR);
  if (!dir.exists) {
    if (!create) {
      return null;
    }
    dir.create({ idempotent: true });
  }
  return dir;
}

function baseName(uri: string): string {
  return decodeURIComponent(uri.split('/').pop() ?? 'file');
}

/**
 * Parks a file in the hold folder instead of deleting it. Returns the held
 * uri, or null when it could not be parked (the caller then LEAVES the file
 * where it is). move() repoints the File object at the destination, so only
 * the destination object is used afterwards.
 */
export function holdFile(uri: string, videoId: string): string | null {
  try {
    const src = new File(uri);
    if (!src.exists) {
      return null;
    }
    const dir = holdDir(true);
    if (!dir) {
      return null;
    }
    const dst = new File(dir, heldFileName(videoId, Date.now(), baseName(uri)));
    src.moveSync(dst); // the SYNC variant: move() is async in expo-file-system 58
    return dst.exists ? dst.uri : null;
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] could not park ${videoId}: ${toError(error).message}`,
      at: Date.now(),
    });
    return null;
  }
}

/**
 * 8.0.0 — the user DELETED this video: its parked originals go too. Without
 * this the sweep saw "row exists, current file gone" and restored the parked
 * plaintext, bringing a deleted video back. Call only AFTER the delete has
 * committed. Never throws; returns how many held files were removed.
 */
export function discardHeldFor(videoId: string): number {
  let removed = 0;
  try {
    const dir = holdDir(false);
    if (!dir) {
      return 0;
    }
    const wanted = heldIdFor(videoId);
    for (const item of dir.list()) {
      if (!(item instanceof File)) {
        continue;
      }
      const parsed = parseHeldName(baseName(item.uri));
      if (!parsed || parsed.videoId !== wanted) {
        continue;
      }
      try {
        item.delete();
        removed += 1;
      } catch (error) {
        appendErrorLog({
          message: `[originalHold] could not discard a held file of a deleted video: ${toError(error).message}`,
          at: Date.now(),
        });
      }
    }
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] discard failed: ${toError(error).message}`,
      at: Date.now(),
    });
  }
  return removed;
}

type HeldParsed = { videoId: string; filename: string };

async function safeToDiscard(
  held: File,
  parsed: HeldParsed,
  stats: { noRow: number },
  row: Awaited<ReturnType<typeof videosRepo.getVideoById>>,
): Promise<boolean> {
  try {
    if (!row) {
      // Nothing to verify it against, so it is NEVER deleted here (an empty or
      // reset library, a purged-trash leftover and a parked orphan all look
      // the same). The trash purge (discardHeldFor) is the only delete path.
      stats.noRow += 1; // one summary line per pass, written by the caller
      return false;
    }
    if (row.storage !== 'private') {
      return false;
    }
    const heldIsEncrypted = parsed.filename.endsWith(ENCRYPTED_VIDEO_SUFFIX);
    const rowIsEncrypted = row.is_encrypted === 1;
    if (heldIsEncrypted === rowIsEncrypted) {
      return false; // cannot be compared: keep
    }
    const encUri = heldIsEncrypted ? held.uri : row.uri;
    const plainUri = heldIsEncrypted ? row.uri : held.uri;
    await verifyEncryptedMatchesPlain(encUri, plainUri);
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] kept a held file, could not verify it: ${toError(error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/**
 * Boot sweep: restore a held file whose converted file vanished (never for a
 * trashed video). A held file whose converted file is alive and whose
 * retention passed is only QUEUED here; the deferred runHeldDiscards deletes
 * it after verifying it. Held files with no library row (parked orphans,
 * leftovers) are never deleted by the sweep, only by the trash purge.
 * Anything unreadable is kept. Returns the counts (deleted is always 0 here).
 */
export async function sweepHeldOriginals(
  options: { autoDrain?: boolean } = {},
): Promise<{ restored: number; deleted: number }> {
  const out = { restored: 0, deleted: 0 };
  const toDiscard: string[] = [];
  // 8.3.0 — PAUSE while the storage migration runs. The migration is rewriting
  // the rows' uris and (in Option A) deleting the internal originals it just
  // verified; a restore decided from a half-updated picture would move a file
  // back on top of a migration that is still working on the same row. The hold
  // folder itself stays internal and untouched either way.
  const migration = await getMigrationState().catch(() => null);
  if (migration?.status === 'running') {
    return out;
  }
  const dir = holdDir(false);
  if (!dir) {
    return out;
  }
  let db;
  try {
    db = await openDatabase();
  } catch {
    return out; // no database answer = keep everything
  }
  // 8.0.0 — videos the user deleted (they sit in the trash): never restored.
  // If the trash cannot be read, nothing is restored or deleted at all.
  let trashedIds: Set<string>;
  try {
    trashedIds = new Set((await trashRepo.getTrashItems(db)).map((t) => heldIdFor(t.video_id)));
  } catch {
    return out;
  }
  for (const item of dir.list()) {
    if (!(item instanceof File)) {
      continue;
    }
    try {
      const parsed = parseHeldName(baseName(item.uri));
      if (!parsed) {
        continue; // unknown file: never touched
      }
      const row = await videosRepo.getVideoById(db, decodeHeldId(parsed.videoId));
      let current: { currentFileExists: boolean } | null = null;
      if (row && row.storage === 'private') {
        current = { currentFileExists: new File(row.uri).exists };
      }
      const decision = decideHeld({
        now: Date.now(),
        heldAt: parsed.heldAt,
        row: current,
        trashed: trashedIds.has(parsed.videoId),
      });
      if (decision === 'delete') {
        // 8.0.0 — NOT verified or deleted here: reading two whole videos is
        // far too heavy for the boot path. The file is queued and the
        // deferred, one-at-a-time pass below decides (it keeps on any doubt).
        toDiscard.push(item.uri);
      } else if (decision === 'restore' && row) {
        const target = new File(
          new Directory(Paths.document, 'myreels-private'),
          `${parsed.videoId}-restored-${parsed.filename}`,
        );
        await item.move(target);
        if (target.exists) {
          await videosRepo.restoreRowFile(db, row.id, {
            uri: target.uri,
            isEncrypted: parsed.filename.endsWith(ENCRYPTED_VIDEO_SUFFIX),
          });
          out.restored += 1;
        }
      }
    } catch (error) {
      appendErrorLog({
        message: `[originalHold] sweep step failed: ${toError(error).message}`,
        at: Date.now(),
      });
    }
  }
  if (out.restored > 0) {
    await useLibraryStore.getState().hydrate();
  }
  if (toDiscard.length > 0) {
    pendingDiscards = toDiscard;
    discardCancelled = false; // only a NEW boot schedule clears an earlier cancel
    if (options.autoDrain !== false) {
      setTimeout(() => {
        void runHeldDiscards();
      }, DISCARD_START_DELAY_MS);
    }
  }
  return out;
}

const DISCARD_START_DELAY_MS = 45_000;
const DISCARD_PAUSE_MS = 300;
let pendingDiscards: string[] = [];
let discarding = false;
let discardCancelled = false;

/** Stops the deferred pass after the item in flight (a later boot re-queues). */
export function cancelHeldDiscards(): void {
  discardCancelled = true;
}

/**
 * 8.0.0 — the deferred pass: ONE held file at a time, each re-judged from
 * fresh state and deleted only when the file that replaced it is PROVEN to
 * hold the same video (every GCM tag + byte-for-byte). Anything unverifiable
 * (key problem, mismatch, unreadable, same-kind pair, no row while the
 * library is empty or the video is trashed) is KEPT and logged; it stays in
 * the hold folder until a later pass can prove it. Returns how many were
 * deleted.
 */
export async function runHeldDiscards(): Promise<number> {
  if (discarding) {
    return 0;
  }
  discarding = true;
  const queue = pendingDiscards;
  pendingDiscards = [];
  let deleted = 0;
  const stats = { noRow: 0 };
  try {
    const db = await openDatabase();
    for (const uri of queue) {
      if (discardCancelled) {
        break;
      }
      try {
        const item = new File(uri);
        if (!item.exists) {
          continue;
        }
        const parsed = parseHeldName(baseName(item.uri));
        if (!parsed) {
          continue;
        }
        const trashedIds = new Set(
          (await trashRepo.getTrashItems(db)).map((t) => heldIdFor(t.video_id)),
        );
        const row = await videosRepo.getVideoById(db, decodeHeldId(parsed.videoId));
        const current =
          row && row.storage === 'private' ? { currentFileExists: new File(row.uri).exists } : null;
        const decision = decideHeld({
          now: Date.now(),
          heldAt: parsed.heldAt,
          row: current,
          trashed: trashedIds.has(parsed.videoId),
        });
        if (decision === 'delete' && (await safeToDiscard(item, parsed, stats, row))) {
          item.delete();
          deleted += 1;
        }
      } catch (error) {
        appendErrorLog({
          message: `[originalHold] deferred discard step failed: ${toError(error).message}`,
          at: Date.now(),
        });
      }
      await new Promise((resolve) => setTimeout(resolve, DISCARD_PAUSE_MS)); // never hog the thread
    }
    if (stats.noRow > 0) {
      appendErrorLog({
        message: `[originalHold] kept ${stats.noRow} held file(s) with no library row (nothing to verify them against)`,
        at: Date.now(),
      });
    }
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] deferred discard pass failed: ${toError(error).message}`,
      at: Date.now(),
    });
  } finally {
    discarding = false;
  }
  return deleted;
}

// ── 8.0.0: the user's own review / clean of the hold folder ────────────────

type ReviewJudgement = { state: HeldState; row: Awaited<ReturnType<typeof videosRepo.getVideoById>> };

/** Judges one held file from FRESH database and disk state. 'no-video' is
 *  only believed when the library itself looks healthy: an empty videos table
 *  (a recreated or failed-to-load database) says nothing about a held file, so
 *  then it is 'unverifiable' and can never be deleted. Throws on a db error. */
async function judgeHeld(
  db: Awaited<ReturnType<typeof openDatabase>>,
  uri: string,
  parsed: { videoId: string; filename: string },
  trashedIds: ReadonlySet<string>,
  libraryHasRows: boolean,
): Promise<ReviewJudgement> {
  const row = await videosRepo.getVideoById(db, decodeHeldId(parsed.videoId));
  let state = classifyHeld({
    heldEncrypted: parsed.filename.endsWith(ENCRYPTED_VIDEO_SUFFIX),
    row: row
      ? {
          storage: row.storage,
          currentFileExists: row.storage === 'private' ? new File(row.uri).exists : true,
          rowEncrypted: row.is_encrypted === 1,
          usesHeldFile: row.uri === uri,
        }
      : null,
    trashed: trashedIds.has(parsed.videoId),
  });
  if (state === 'no-video' && !libraryHasRows) {
    state = 'unverifiable';
  }
  return { state, row };
}

async function trashedHeldIds(db: Awaited<ReturnType<typeof openDatabase>>): Promise<Set<string>> {
  return new Set((await trashRepo.getTrashItems(db)).map((t) => heldIdFor(t.video_id)));
}

export type HeldReviewEntry = {
  /** The held file's uri (the key for delete). */
  uri: string;
  videoId: string;
  /** Name of the held file as parked (sanitized original file name). */
  filename: string;
  heldAt: number;
  sizeBytes: number;
  state: HeldState;
  /** The library video it belongs to, when there is one. */
  videoName: string | null;
};

/** Lists the held files with what the user needs to judge each one. Reads
 *  only (no verification, nothing is touched). Never throws; on any doubt
 *  about the database or the trash it returns an empty list. */
export async function listHeldForReview(): Promise<HeldReviewEntry[]> {
  const out: HeldReviewEntry[] = [];
  if (isDecoySession()) {
    return out; // a decoy session never sees the real private files
  }
  try {
    const dir = holdDir(false);
    if (!dir) {
      return out;
    }
    const db = await openDatabase();
    const trashedIds = await trashedHeldIds(db);
    const libraryHasRows = (await videosRepo.getAllVideos(db)).length > 0;
    for (const item of dir.list()) {
      if (!(item instanceof File)) {
        continue;
      }
      const parsed = parseHeldName(baseName(item.uri));
      if (!parsed) {
        continue; // unknown file: never shown, never touched
      }
      const { state, row } = await judgeHeld(db, item.uri, parsed, trashedIds, libraryHasRows);
      out.push({
        uri: item.uri,
        videoId: decodeHeldId(parsed.videoId),
        filename: parsed.filename,
        heldAt: parsed.heldAt,
        sizeBytes: item.size ?? 0,
        state,
        videoName: row?.filename ?? null,
      });
    }
    out.sort((a, b) => b.heldAt - a.heldAt);
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] review list failed: ${toError(error).message}`,
      at: Date.now(),
    });
    return [];
  }
  return out;
}

export type HeldDeleteOutcome =
  | 'deleted'
  | 'kept-unverified' // could not PROVE the current file holds the same video
  | 'kept-state' // not deletable (trash / only copy / in use / unverifiable)
  | 'kept-confirm' // a no-video file without the strong confirmation
  | 'busy'
  | 'missing'
  | 'error';

/** True only for `<dir>/<name>` with a plain name: no nested path, no "." or
 *  ".." segment (also not percent-encoded), so the uri cannot climb out of the
 *  hold folder. */
function isDirectChild(dirUri: string, uri: string): boolean {
  if (!uri.startsWith(`${dirUri}/`)) {
    return false;
  }
  const rest = uri.slice(dirUri.length + 1);
  let decoded: string;
  try {
    decoded = decodeURIComponent(rest);
  } catch {
    return false;
  }
  for (const part of [rest, decoded]) {
    if (part === '' || part === '.' || part === '..' || part.includes('/') || part.includes('\\')) {
      return false;
    }
  }
  return true;
}

/**
 * Deletes ONE held file the user picked. Judges from FRESH state (the list
 * the user saw may be old), and refuses anything that is not safe:
 *  - the file must still be inside the hold folder and parse as a held name;
 *  - 'replaced' is deleted only after verifyEncryptedMatchesPlain proves the
 *    video's current file equals it (every GCM tag + byte for byte);
 *  - 'no-video' only with `confirmedNoVideo` (the user's explicit extra yes);
 *  - every other state is kept.
 * Never throws.
 */
export async function deleteHeldForReview(
  uri: string,
  options: { confirmedNoVideo?: boolean } = {},
): Promise<HeldDeleteOutcome> {
  if (isDecoySession()) {
    return 'kept-state'; // a decoy session never touches the real private files
  }
  if (discarding) {
    return 'busy'; // the background pass is running: one at a time
  }
  discarding = true; // the background pass must not run beside this delete
  try {
    const dir = holdDir(false);
    if (!dir || !isDirectChild(dir.uri, uri)) {
      return 'missing';
    }
    const item = new File(uri);
    if (!item.exists) {
      return 'missing';
    }
    const parsed = parseHeldName(baseName(item.uri));
    if (!parsed) {
      return 'kept-state';
    }
    const db = await openDatabase();
    const first = await judgeHeld(
      db,
      item.uri,
      parsed,
      await trashedHeldIds(db),
      (await videosRepo.getAllVideos(db)).length > 0,
    );
    const state = first.state;
    if (!isDeletable(state)) {
      return 'kept-state';
    }
    if (state === 'no-video') {
      if (!options.confirmedNoVideo) {
        return 'kept-confirm';
      }
    } else {
      if (!(await safeToDiscard(item, parsed, { noRow: 0 }, first.row))) {
        return 'kept-unverified';
      }
    }
    // The proof took time: judge AGAIN from fresh state right before deleting.
    // Anything that changed (trashed, converted again, the file replaced, the
    // row gone or pointing elsewhere) keeps the file.
    const again = await judgeHeld(
      db,
      item.uri,
      parsed,
      await trashedHeldIds(db),
      (await videosRepo.getAllVideos(db)).length > 0,
    );
    if (isDecoySession()) {
      return 'kept-state'; // the session flipped during the proof
    }
    if (again.state !== state || again.row?.uri !== first.row?.uri || again.row?.is_encrypted !== first.row?.is_encrypted) {
      return 'kept-state';
    }
    if (!item.exists) {
      return 'missing';
    }
    item.delete();
    return 'deleted';
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] review delete failed: ${toError(error).message}`,
      at: Date.now(),
    });
    return 'error';
  } finally {
    discarding = false;
  }
}

// ── 8.3.5: proof as a WARNING, and a delete the user can always make ────────

export type HeldInspection = {
  proof: HeldProof;
  /** One line for the screen: why the proof says what it says. */
  detail: string;
  /** The other copy's uri when one was found (never shown as a path). */
  otherCopyBytes: number | null;
};

/** Reads both files in 64 KiB chunks and compares them byte for byte. */
async function filesByteEqual(aUri: string, bUri: string): Promise<boolean> {
  const a = new File(aUri);
  const b = new File(bUri);
  if (!a.exists || !b.exists) {
    return false;
  }
  const ha = a.open(FileMode.ReadOnly);
  const hb = b.open(FileMode.ReadOnly);
  try {
    const size = ha.size ?? a.size ?? 0;
    const otherSize = hb.size ?? b.size ?? 0;
    if (size !== otherSize) {
      return false;
    }
    if (size === 0) {
      return true; // two empty files are equal, not «different»
    }
    const CHUNK = 64 * 1024;
    for (let offset = 0; offset < size; offset += CHUNK) {
      const length = Math.min(CHUNK, size - offset);
      ha.offset = offset;
      hb.offset = offset;
      const x = await ha.readBytes(length);
      const y = await hb.readBytes(length);
      if (x.length !== y.length) {
        return false;
      }
      for (let i = 0; i < x.length; i += 1) {
        if (x[i] !== y[i]) {
          return false;
        }
      }
    }
    return true;
  } finally {
    try {
      ha.close();
      hb.close();
    } catch {
      // ignore
    }
  }
}

/**
 * 8.3.5 — the proof step BEFORE a delete the user asked for. It never blocks:
 * its verdict is shown as a warning and recorded in the log. The user's
 * decision is the authority (his rule: «لو مفيش نسخة تانية يتقاله ويقدر يحذف»).
 *
 *  - a held ORIGINAL whose row points at the encrypted copy → the real content
 *    proof (`verifyEncryptedMatchesPlain`: every GCM tag + byte for byte);
 *  - an orphan-parked encrypted copy (`orphan__…__m_<id>.mrlv`) → its id names
 *    the row, and the held bytes are compared with the row's current file;
 *  - anything else → no other copy found (or nothing to compare against).
 */
export async function inspectHeldFile(uri: string): Promise<HeldInspection> {
  const none: HeldInspection = { proof: 'no-other-copy', detail: 'no-other-copy', otherCopyBytes: null };
  const unknown = (detail: string): HeldInspection => ({ proof: 'unverifiable', detail, otherCopyBytes: null });
  try {
    const dir = holdDir(false);
    if (!dir || !isDirectChild(dir.uri, uri)) {
      return unknown('outside-hold');
    }
    const item = new File(uri);
    if (!item.exists) {
      return { proof: 'unverifiable', detail: 'missing', otherCopyBytes: null };
    }
    const parsed = parseHeldName(baseName(item.uri));
    if (!parsed) {
      return { proof: 'unverifiable', detail: 'unknown-name', otherCopyBytes: null };
    }
    const db = await openDatabase();
    const libraryHasRows = (await videosRepo.getAllVideos(db)).length > 0;
    const heldEncrypted = parsed.filename.endsWith(ENCRYPTED_VIDEO_SUFFIX);

    // An orphan-parked encrypted copy still carries the video id in the name.
    if (parsed.videoId === 'orphan') {
      const id = orphanVideoId(parsed.filename);
      if (!id) {
        return none;
      }
      const row = await videosRepo.getVideoById(db, id);
      if (!row) {
        return none;
      }
      if (row.storage !== 'private') {
        return unknown('not-private');
      }
      if (row.uri === item.uri) {
        // The row points at THIS file: comparing it with itself would claim a
        // second copy that does not exist.
        return unknown('in-use');
      }
      if (!new File(row.uri).exists) {
        return none;
      }
      const other = new File(row.uri);
      const same = await filesByteEqual(item.uri, row.uri);
      return {
        proof: same ? 'identical' : 'differs',
        detail: same ? 'identical' : 'differs',
        otherCopyBytes: other.size ?? null,
      };
    }

    if (!libraryHasRows) {
      // An empty library says nothing about a held file: never call that
      // «no other copy».
      return unknown('empty-library');
    }
    const row = await videosRepo.getVideoById(db, decodeHeldId(parsed.videoId));
    if (!row) {
      return none;
    }
    if (row.storage !== 'private') {
      return unknown('not-private');
    }
    if (row.uri === item.uri) {
      return unknown('in-use');
    }
    if (!new File(row.uri).exists) {
      return none;
    }
    const rowEncrypted = row.is_encrypted === 1;
    if (heldEncrypted === rowEncrypted) {
      // Same kind on both sides: no proof is possible.
      return { proof: 'unverifiable', detail: 'same-kind', otherCopyBytes: null };
    }
    const encUri = heldEncrypted ? item.uri : row.uri;
    const plainUri = heldEncrypted ? row.uri : item.uri;
    try {
      await verifyEncryptedMatchesPlain(encUri, plainUri);
      return { proof: 'identical', detail: 'identical', otherCopyBytes: new File(row.uri).size ?? null };
    } catch (error) {
      const message = toError(error).message;
      appendErrorLog({ message: `[originalHold] proof: ${message}`, at: Date.now() });
      // Only an explicit content/size mismatch is a «differs». A vanished file,
      // a key problem or a read error is «cannot compare», not «different».
      const mismatch = /content differs|size differs/i.test(message);
      return {
        proof: mismatch ? 'differs' : 'unverifiable',
        detail: message,
        otherCopyBytes: new File(row.uri).size ?? null,
      };
    }
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] proof could not run: ${toError(error).message}`,
      at: Date.now(),
    });
    return { proof: 'unverifiable', detail: toError(error).message, otherCopyBytes: null };
  }
}

export type HeldDeleteResult =
  | { ok: true; bytes: number; proof: HeldProof }
  | { ok: false; reason: 'missing' | 'outside-hold' | 'decoy' | 'busy' | 'error' };

/**
 * 8.3.5 — deletes ONE held file the user confirmed, whatever the proof said.
 * The rails are about WHICH file can be touched, never about whether the
 * delete is allowed: it must be a direct child of the hold folder, it must
 * exist, and a decoy session may not touch the real files.
 */
export async function deleteHeldFile(uri: string): Promise<HeldDeleteResult> {
  if (isDecoySession()) {
    return { ok: false, reason: 'decoy' };
  }
  // ONE holder at a time: the background pass, the boot restore and the trash
  // purge all move or delete files in this folder.
  if (discarding) {
    return { ok: false, reason: 'busy' };
  }
  discarding = true;
  try {
    const dir = holdDir(false);
    if (!dir || !isDirectChild(dir.uri, uri)) {
      return { ok: false, reason: 'outside-hold' };
    }
    const item = new File(uri);
    if (!item.exists) {
      return { ok: false, reason: 'missing' };
    }
    const bytes = item.size ?? 0;
    const { proof } = await inspectHeldFile(uri);
    if (!item.exists) {
      return { ok: false, reason: 'missing' };
    }
    // The proof can take minutes on a big video: re-check the session right
    // before the file goes, and never delete a folder entry.
    if (isDecoySession()) {
      return { ok: false, reason: 'decoy' };
    }
    if (typeof item.size !== 'number') {
      return { ok: false, reason: 'error' };
    }
    item.delete();
    return { ok: true, bytes, proof };
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] delete failed: ${toError(error).message}`,
      at: Date.now(),
    });
    return { ok: false, reason: 'error' };
  } finally {
    discarding = false;
  }
}

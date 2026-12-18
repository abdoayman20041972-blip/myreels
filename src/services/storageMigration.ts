import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import {
  ENCRYPTED_VIDEO_SUFFIX,
  MRLV_HEADER_BYTES,
  encryptedSizeFor,
  parseHeader,
} from '../domain/videoCrypto';
import {
  EXTERNAL_SUBDIRS,
  MIGRATION_PART_SUFFIX,
  buildOpaqueEncryptedFilename,
  externalAreaForPrivateArea,
  externalDirPath,
  externalRootPath,
  missingBytesFor,
  requiredFreeBytesForMigration,
  selectMigrationCandidates,
  toFilesystemPath,
  type MigrationMode,
} from '../domain/storageRoot';
import { areaFromUri } from '../domain/trash';
import { toError } from '../domain/toError';
import { appendErrorLog } from '../ui/errorLog';
import { useLibraryStore } from '../state/libraryStore';
import { cleanPlaybackTemp } from './videoCrypto';
import { ensureNomediaFile } from './privateStore';
import { freeBytesAtPath, hasAllFilesAccess } from './permissions';
import {
  getMigrationLedger,
  getMigrationState,
  setExternalRootUri,
  setMigrationLedger,
  setMigrationState,
  setStorageTargetMode,
  type LedgerEntry,
  type MigrationState,
  type StorageTargetMode,
} from './storageSettings';
import { currentExternalBase } from './externalBase';
import { createEmptyFile, ensureDirectory, promoteWithinFolder } from './externalFs';

// 8.3.1 — the base resolution moved to its own module so the usage scan, the
// sweeper, the delete path and the key probe can share it instead of each
// reading the (often unwritten) stored setting.
export { resolveExternalBase } from './externalBase';

/**
 * 8.3.0 — the storage migration: encrypted media moves from the app sandbox to
 * ONE neutral folder on the shared volume (`…/.sys_data_01/`), and nothing else
 * moves.
 *
 * Guarantees, in the order they matter:
 *  1. NO VIDEO IS EVER LOST. Every file is copied to a `.part`, the copy is
 *     verified twice (exact size + the MRLV header's own size equation, then a
 *     byte-for-byte comparison), and only then renamed into place and pointed
 *     at by its DB row. A mismatch deletes the `.part` and STOPS with the
 *     source and the row untouched.
 *  2. The internal original survives until the user says otherwise. The default
 *     mode (copy-all) keeps every internal file and records it in a cleanup
 *     ledger; only «تأكيد وحذف النسخ الداخلية القديمة» deletes them.
 *  3. Plaintext never leaves the sandbox: the hold folder, unencrypted videos,
 *     unencrypted photos over 50 MiB and the trash stay internal, and the
 *     screen says how many items that is.
 *  4. The work is resumable: the cursor and the counters are persisted after
 *     EVERY file, so a pause, a crash or a killed app continues where it
 *     stopped instead of starting over.
 *
 * The file and database sides are adapters (`MigrationIo`, `MigrationDb`) so
 * the whole algorithm runs against an in-memory filesystem in tests.
 */

const CHUNK_BYTES = 1024 * 1024;
/** Prefix of the probe file `probeWritable` writes, reads back and deletes. */
const PROBE_NAME = '.probe';
/** Two pre-flights can run at once (screen mount, mode switch, return from
 *  Settings); a shared probe name made one run delete the other's file. */
let probeSeq = 0;
/** Plaintext vault photos above this size are never encrypted (vault rule). */
const VAULT_PHOTO_ENCRYPT_LIMIT_BYTES = 50 * 1024 * 1024;

export type MigrationCandidate = { id: string; uri: string; sizeBytes: number };

export type MigrationFileInfo = { uri: string; name: string; size: number };

export type MigrationIo = {
  exists(uri: string): boolean;
  size(uri: string): number;
  remove(uri: string): void;
  /** Creates the folder (and its `.nomedia`) if needed; true when usable. */
  ensureDir(dirUri: string): boolean;
  /** Writes, reads back and deletes a probe file; true when the volume takes writes. */
  probeWritable(dirUri: string): Promise<boolean>;
  listFiles(dirUri: string): MigrationFileInfo[];
  /** 1 MiB chunked copy into `partUri`; returns the bytes written. */
  copyChunked(
    srcUri: string,
    partUri: string,
    onChunk?: (written: number) => void,
  ): Promise<number>;
  readHeaderBytes(uri: string): Promise<Uint8Array | null>;
  sameContent(aUri: string, bUri: string): Promise<boolean>;
  promote(partUri: string, destUri: string): Promise<void>;
};

export type MigrationDb = {
  listCandidates(externalBase: string): Promise<MigrationCandidate[]>;
  countUnencryptedPrivate(): Promise<number>;
  /** Encrypted, present, app-private rows — the set the migration looks at.
   *  Optional: a caller that cannot answer leaves the live count unknown. */
  countEncryptedPrivate?(): Promise<number>;
  switchUri(id: string, oldUri: string, newUri: string): Promise<boolean>;
  /** The row's uri right now, or null when it is gone. Optional: a caller that
   *  cannot answer must keep the copy rather than delete it. */
  currentUri?(id: string): Promise<string | null>;
  refreshRow(id: string, newUri: string): void;
  getState(): Promise<MigrationState>;
  saveState(state: MigrationState): Promise<void>;
  getLedger(): Promise<LedgerEntry[]>;
  saveLedger(entries: LedgerEntry[]): Promise<void>;
  setTargetMode(mode: StorageTargetMode): Promise<void>;
  removePlayCacheFor(id: string): void;
};

export type MigrationPreflight = {
  hasAccess: boolean;
  externalBase: string;
  foldersReady: boolean;
  candidates: MigrationCandidate[];
  /** False when the candidate list could not be read: the count is unknown, not zero. */
  candidatesKnown: boolean;
  /** Encrypted present app-private rows, or null when the count could not be read. */
  encryptedPrivateCount: number | null;
  unmigratedTotalBytes: number;
  largestFileBytes: number;
  skippedUnencryptedVideos: number;
  skippedPlaintextVaultPhotos: number;
  trashBytes: number;
  freeBytes: number;
  requiredBytes: number;
  enoughSpace: boolean;
  missingBytes: number;
};

export type MigrationProgress = {
  videoId: string;
  index: number;
  total: number;
  bytesCopied: number;
  totalBytes: number;
  bytesPerSecond: number;
};

export type MigrationRunResult = {
  status: MigrationState['status'];
  mode: MigrationMode;
  movedCount: number;
  movedBytes: number;
  failedIds: string[];
  total: number;
};

export type MigrationStartResult =
  | { ok: true; preflight: MigrationPreflight; run: MigrationRunResult }
  | {
      ok: false;
      reason: 'no-access' | 'no-space' | 'folders' | 'no-candidates';
      preflight: MigrationPreflight;
    };

/* ------------------------------------------------------------------ */
/* real adapters                                                       */
/* ------------------------------------------------------------------ */

function quietRemove(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // best effort: the leftover cleaner retries
  }
}

export const realMigrationIo: MigrationIo = {
  exists(uri) {
    try {
      return new File(uri).exists;
    } catch {
      return false;
    }
  },
  size(uri) {
    try {
      return new File(uri).size ?? 0;
    } catch {
      return 0;
    }
  },
  remove: quietRemove,
  ensureDir(dirUri) {
    try {
      // `Directory.create()` threw on every missing folder: its write gate is
      // `File.canWrite()` of the folder itself, which a folder that does not
      // exist yet fails. ensureDirectory() builds it through its parent.
      const dir = ensureDirectory(dirUri);
      if (!dir) {
        appendErrorLog({
          message: `[storageMigration] the destination folder could not be created: ${dirUri}`,
          at: Date.now(),
        });
        return false;
      }
      return ensureNomediaFile(dir);
    } catch (error) {
      appendErrorLog({
        message: `[storageMigration] the destination folder could not be prepared: ${toError(error).message}`,
        at: Date.now(),
      });
      return false;
    }
  },
  async probeWritable(dirUri) {
    const probeRef: { current: File | null } = { current: null };
    try {
      const dir = ensureDirectory(dirUri);
      if (!dir) {
        appendErrorLog({
          message: `[storageMigration] the write probe has no folder: ${dirUri}`,
          at: Date.now(),
        });
        return false;
      }
      // `probe.create()` was the second half of the same defect: a NEW file on
      // the shared volume fails the WRITE gate that reads File.canWrite() of
      // the file itself. It is created through its folder instead.
      probeSeq += 1;
      const probe = createEmptyFile(new File(dir, `${PROBE_NAME}-${Date.now()}-${probeSeq}`).uri);
      probeRef.current = probe;
      if (!probe) {
        appendErrorLog({
          message: `[storageMigration] the write probe could not be created in: ${dirUri}`,
          at: Date.now(),
        });
        return false;
      }
      await probe.write('ok');
      return probe.textSync() === 'ok';
    } catch (error) {
      appendErrorLog({
        message: `[storageMigration] the destination folder rejected the write probe: ${toError(error).message}`,
        at: Date.now(),
      });
      return false;
    } finally {
      // Never leave a probe behind, and never let a failed delete fail the
      // check: the read-back above is the proof.
      try {
        probeRef.current?.delete();
      } catch {
        /* best effort */
      }
    }
  },
  listFiles(dirUri) {
    try {
      const dir = new Directory(dirUri);
      if (!dir.exists) {
        return [];
      }
      return dir.list().flatMap((item) => {
        if (!(item instanceof File)) {
          return [];
        }
        try {
          return [{ uri: item.uri, name: item.name, size: item.size ?? 0 }];
        } catch {
          return [];
        }
      });
    } catch (error) {
      appendErrorLog({
        message: `[storageMigration] listing failed: ${toError(error).message}`,
        at: Date.now(),
      });
      throw error; // callers decide (the sweeps fail closed)
    }
  },
  async copyChunked(srcUri, partUri, onChunk) {
    const source = new File(srcUri);
    // The `.part` is a NEW file on the shared volume, so `part.create()` hit
    // the same WRITE gate as the folder: it is created through its folder.
    // A `.part` left by an interrupted run is reused, not recreated.
    const part = createEmptyFile(partUri);
    if (!part) {
      throw new Error(`the destination file could not be created: ${partUri}`);
    }
    const reader = source.open(FileMode.ReadOnly);
    const writer = part.open(FileMode.Truncate);
    let written = 0;
    try {
      for (;;) {
        reader.offset = written;
        const chunk = await reader.readBytes(CHUNK_BYTES);
        if (chunk.length === 0) {
          break;
        }
        await writer.writeBytes(chunk);
        written += chunk.length;
        onChunk?.(written);
      }
    } finally {
      try {
        reader.close();
        writer.close();
      } catch {
        // handles are closed at most once
      }
    }
    return written;
  },
  async readHeaderBytes(uri) {
    try {
      const file = new File(uri);
      if (!file.exists) {
        return null;
      }
      const handle = file.open(FileMode.ReadOnly);
      try {
        handle.offset = 0;
        const bytes = await handle.readBytes(MRLV_HEADER_BYTES);
        return bytes.length >= MRLV_HEADER_BYTES ? bytes : null;
      } finally {
        handle.close();
      }
    } catch {
      return null;
    }
  },
  async sameContent(aUri, bUri) {
    const a = new File(aUri);
    const b = new File(bUri);
    if (!a.exists || !b.exists) {
      return false;
    }
    if ((a.size ?? 0) !== (b.size ?? 0)) {
      return false;
    }
    const ha = a.open(FileMode.ReadOnly);
    const hb = b.open(FileMode.ReadOnly);
    try {
      for (;;) {
        const ca = await ha.readBytes(CHUNK_BYTES);
        const cb = await hb.readBytes(CHUNK_BYTES);
        if (ca.length !== cb.length) {
          return false;
        }
        if (ca.length === 0) {
          return true;
        }
        for (let i = 0; i < ca.length; i += 1) {
          if (ca[i] !== cb[i]) {
            return false;
          }
        }
      }
    } finally {
      try {
        ha.close();
        hb.close();
      } catch {
        // handles are closed at most once
      }
    }
  },
  async promote(partUri, destUri) {
    // Same folder, so this is a rename: atomic and instant. promoteWithinFolder
    // asks for WRITE on the source only (move() asked it of a destination that
    // did not exist yet), checks the two share a folder, and REPOINTS `part` at
    // the destination, which is why the caller must never delete it afterwards.
    promoteWithinFolder(partUri, destUri);
  },
};

export const realMigrationDb: MigrationDb = {
  async listCandidates(externalBase) {
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    return selectMigrationCandidates(rows, externalBase);
  },
  async countEncryptedPrivate() {
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    return rows.filter(
      (row) => row.storage === 'private' && row.is_encrypted === 1 && row.is_missing === 0,
    ).length;
  },
  async countUnencryptedPrivate() {
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    return rows.filter(
      (row) => row.storage === 'private' && row.is_encrypted !== 1 && row.is_missing === 0,
    ).length;
  },
  async currentUri(id) {
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    return rows.find((row) => row.id === id)?.uri ?? null;
  },
  async switchUri(id, oldUri, newUri) {
    const db = await openDatabase();
    // The same conditional shape as videosRepo.markEncrypted: a row that moved
    // or was deleted while the file was being copied is never touched.
    const result = await db.runAsync('UPDATE videos SET uri = ? WHERE id = ? AND uri = ?', [
      newUri,
      id,
      oldUri,
    ]);
    return result.changes > 0;
  },
  refreshRow(id, newUri) {
    const videos = new Map(useLibraryStore.getState().videos);
    const current = videos.get(id);
    if (current) {
      videos.set(id, { ...current, uri: newUri });
      useLibraryStore.setState({ videos });
    }
  },
  getState: getMigrationState,
  saveState: setMigrationState,
  getLedger: getMigrationLedger,
  saveLedger: setMigrationLedger,
  setTargetMode: setStorageTargetMode,
  removePlayCacheFor() {
    // The playback temps are named `<videoId>-<seq>.mp4`; deleting every temp
    // that is not in use is exactly the "stale copies of this video" the spec
    // asks for, and it can never pull a file from under a player.
    cleanPlaybackTemp(null, false);
  },
};

/* ------------------------------------------------------------------ */
/* pre-flight                                                          */
/* ------------------------------------------------------------------ */

/** Creates the neutral root, its three subfolders and every `.nomedia`. */
export async function ensureExternalStructure(
  externalBase: string,
  io: MigrationIo,
): Promise<boolean> {
  if (!externalBase) {
    return false;
  }
  const root = externalRootPath(externalBase);
  if (!io.ensureDir(root) || !(await io.probeWritable(root))) {
    return false;
  }
  for (const area of ['vault', 'private', 'vault-images'] as const) {
    if (!io.ensureDir(externalDirPath(externalBase, area))) {
      return false;
    }
  }
  return true;
}

/** Sizes of the plaintext vault photos that stay internal (count only). */
function countInternalPlaintextVaultPhotos(): number {
  try {
    const dir = new Directory(Paths.document, 'myreels-vault-images');
    if (!dir.exists) {
      return 0;
    }
    let count = 0;
    for (const item of dir.list()) {
      if (!(item instanceof File)) {
        continue;
      }
      if ((item.size ?? 0) > VAULT_PHOTO_ENCRYPT_LIMIT_BYTES && !item.uri.endsWith('.mrlc')) {
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

export async function prepareMigration(options: {
  mode: MigrationMode;
  externalBase?: string;
  io?: MigrationIo;
  db?: MigrationDb;
}): Promise<MigrationPreflight> {
  const io = options.io ?? realMigrationIo;
  const db = options.db ?? realMigrationDb;
  const externalBase = options.externalBase ?? (await currentExternalBase()) ?? '';
  const hasAccess = hasAllFilesAccess();
  const foldersReady = hasAccess ? await ensureExternalStructure(externalBase, io) : false;
  if (foldersReady) {
    // 8.3.1 — remember the destination as soon as it is proven usable, not when
    // the run reaches «done». Between «copied everything» and «done» the rows
    // already point outside, and every reader that only trusted the stored base
    // treated those files as if they were still in the sandbox.
    await setExternalRootUri(externalBase).catch(() => undefined);
  }

  // A failed read is «cannot tell», never «nothing to move».
  let candidatesKnown = true;
  const candidates = await db.listCandidates(externalBase).catch(() => {
    candidatesKnown = false;
    return [] as MigrationCandidate[];
  });
  const unmigratedTotalBytes = candidates.reduce((n, c) => n + Math.max(0, c.sizeBytes), 0);
  const largestFileBytes = candidates.reduce((n, c) => Math.max(n, c.sizeBytes), 0);
  const skippedUnencryptedVideos = await db.countUnencryptedPrivate().catch(() => 0);
  const encryptedPrivateCount = db.countEncryptedPrivate
    ? await db.countEncryptedPrivate().catch(() => null)
    : null;
  let trashBytes = 0;
  try {
    trashBytes = io
      .listFiles(`${Paths.document.uri.replace(/\/+$/, '')}/myreels-trash`)
      .reduce((n, f) => n + f.size, 0);
  } catch {
    trashBytes = 0;
  }
  // 8.3.1 — the native helper takes a filesystem path; it was being handed the
  // file:// uri, so StatFs stat'ed a path that does not exist and threw.
  const freeBytes = externalBase ? freeBytesAtPath(toFilesystemPath(externalBase)) : Number.NaN;
  const requiredBytes = requiredFreeBytesForMigration(
    options.mode,
    unmigratedTotalBytes,
    largestFileBytes,
  );
  const enoughSpace = Number.isFinite(freeBytes) ? freeBytes >= requiredBytes : false;
  return {
    hasAccess,
    externalBase,
    foldersReady,
    candidates,
    candidatesKnown,
    encryptedPrivateCount,
    unmigratedTotalBytes,
    largestFileBytes,
    skippedUnencryptedVideos,
    skippedPlaintextVaultPhotos: countInternalPlaintextVaultPhotos(),
    trashBytes,
    freeBytes,
    requiredBytes,
    enoughSpace,
    missingBytes: missingBytesFor(requiredBytes, freeBytes),
  };
}

/* ------------------------------------------------------------------ */
/* the run                                                             */
/* ------------------------------------------------------------------ */

let pauseRequested = false;

/** Asks a running migration to stop after the file it is on. */
export function pauseMigration(): void {
  pauseRequested = true;
}

export function isMigrationPaused(): boolean {
  return pauseRequested;
}

/** Test hook. */
export function resetMigrationStateForTests(): void {
  pauseRequested = false;
}

function upsertLedger(ledger: LedgerEntry[], entry: LedgerEntry): LedgerEntry[] {
  const next = ledger.filter((e) => e.videoId !== entry.videoId);
  next.push(entry);
  return next;
}

type CopyFailure = 'size' | 'header' | 'content';

/** Both gates on the `.part` BEFORE it may replace anything. */
async function verifyPart(
  io: MigrationIo,
  srcUri: string,
  partUri: string,
  srcSize: number,
): Promise<CopyFailure | 'ok'> {
  if (io.size(partUri) !== srcSize) {
    return 'size';
  }
  const head = await io.readHeaderBytes(partUri);
  const header = head ? parseHeader(head) : null;
  if (!header || srcSize !== encryptedSizeFor(header.plainSize, header.chunkSize)) {
    return 'header';
  }
  if (!(await io.sameContent(srcUri, partUri))) {
    return 'content';
  }
  return 'ok';
}

/**
 * Runs (or resumes) the migration. Returns the persisted end state.
 * `shouldPause` lets a test (or the UI) stop between files.
 */
export async function runMigration(options: {
  mode: MigrationMode;
  externalBase: string;
  io?: MigrationIo;
  db?: MigrationDb;
  onProgress?: (p: MigrationProgress) => void;
  shouldPause?: () => boolean;
}): Promise<MigrationRunResult> {
  const io = options.io ?? realMigrationIo;
  const db = options.db ?? realMigrationDb;
  const mode = options.mode;
  const candidates = await db.listCandidates(options.externalBase);
  const total = candidates.length;
  const totalBytes = candidates.reduce((n, c) => n + Math.max(0, c.sizeBytes), 0);

  let state: MigrationState = await db.getState();
  state = { ...state, status: 'running', mode, failedIds: [], updatedAt: Date.now() };
  await db.saveState(state);

  let ledger = mode === 'copy-all' ? await db.getLedger() : [];
  let bytesCopied = 0;
  let paused = false;
  const failedIds: string[] = [];
  const startedAt = Date.now();

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (pauseRequested || options.shouldPause?.()) {
      paused = true;
      break;
    }
    const area = externalAreaForPrivateArea(areaFromUri(candidate.uri)) ?? 'private';
    const dir = externalDirPath(options.externalBase, area);
    const destUri = `${dir}/${buildOpaqueEncryptedFilename(candidate.id, ENCRYPTED_VIDEO_SUFFIX)}`;
    const partUri = `${destUri}${MIGRATION_PART_SUFFIX}`;

    if (!io.exists(candidate.uri)) {
      appendErrorLog({
        message: `[storageMigration] source missing for ${candidate.id}, skipped`,
        at: Date.now(),
      });
      failedIds.push(candidate.id);
      continue;
    }
    const srcSize = io.size(candidate.uri);
    io.remove(partUri); // a crashed run may have left one

    let written = 0;
    try {
      written = await io.copyChunked(candidate.uri, partUri, (n) => {
        bytesCopied = n;
        options.onProgress?.({
          videoId: candidate.id,
          index,
          total,
          bytesCopied: n,
          totalBytes,
          bytesPerSecond:
            Date.now() > startedAt ? Math.round((n / (Date.now() - startedAt)) * 1000) : 0,
        });
      });
    } catch (error) {
      io.remove(partUri);
      failedIds.push(candidate.id);
      appendErrorLog({
        message: `[storageMigration] copy failed for ${candidate.id}: ${toError(error).message}`,
        at: Date.now(),
      });
      break;
    }
    if (written !== srcSize) {
      io.remove(partUri);
      failedIds.push(candidate.id);
      appendErrorLog({
        message: `[storageMigration] copy short for ${candidate.id}: ${written} of ${srcSize}`,
        at: Date.now(),
      });
      break;
    }
    const verdict = await verifyPart(io, candidate.uri, partUri, srcSize);
    if (verdict !== 'ok') {
      // Roll back EVERYTHING for this file: the `.part` goes, the source and
      // the row are untouched, and the run stops so the user can look.
      io.remove(partUri);
      failedIds.push(candidate.id);
      appendErrorLog({
        message: `[storageMigration] verification failed (${verdict}) for ${candidate.id}; source and row untouched`,
        at: Date.now(),
      });
      break;
    }

    try {
      await io.promote(partUri, destUri);
    } catch (error) {
      io.remove(partUri);
      failedIds.push(candidate.id);
      appendErrorLog({
        message: `[storageMigration] rename failed for ${candidate.id}: ${toError(error).message}`,
        at: Date.now(),
      });
      break;
    }
    if (!io.exists(destUri) || io.size(destUri) !== srcSize) {
      failedIds.push(candidate.id);
      appendErrorLog({
        message: `[storageMigration] renamed file unreadable for ${candidate.id}`,
        at: Date.now(),
      });
      break;
    }

    // The row moves only if it STILL points at the file we copied.
    const switched = await db.switchUri(candidate.id, candidate.uri, destUri).catch(() => false);
    if (!switched) {
      // The row moved or was deleted while the copy ran. The verified copy is
      // removed ONLY when nothing points at it: an earlier or a concurrent run
      // may already have switched this row to `destUri`, and deleting it then
      // would take the live file while the internal original is gone. When the
      // row cannot be read, the copy is kept.
      // undefined = «cannot tell», and that must never delete: the row may
      // already point at this very copy, which would then be the only file left.
      let currentUri: string | null | undefined;
      if (db.currentUri) {
        try {
          currentUri = await db.currentUri(candidate.id);
        } catch {
          currentUri = undefined;
        }
      }
      if (currentUri === undefined) {
        appendErrorLog({
          message: `[storageMigration] cannot read row ${candidate.id}; keeping its verified copy`,
          at: Date.now(),
        });
      } else if (currentUri === destUri) {
        appendErrorLog({
          message: `[storageMigration] row ${candidate.id} already points at the copy; keeping it`,
          at: Date.now(),
        });
      } else {
        io.remove(destUri); // the row moved/was deleted meanwhile: keep the source
      }
      failedIds.push(candidate.id);
      continue;
    }
    db.refreshRow(candidate.id, destUri);

    if (mode === 'copy-all') {
      ledger = upsertLedger(ledger, {
        videoId: candidate.id,
        oldInternalUri: candidate.uri,
        externalUri: destUri,
        bytes: srcSize,
      });
      await db.saveLedger(ledger);
    } else {
      // Option A only, and only ever chosen by hand: the internal original goes
      // NOW that the copy is verified and the row points at it.
      io.remove(candidate.uri);
      db.removePlayCacheFor(candidate.id);
    }

    state = {
      ...state,
      lastVideoId: candidate.id,
      movedCount: state.movedCount + 1,
      movedBytes: state.movedBytes + srcSize,
      updatedAt: Date.now(),
    };
    await db.saveState(state);
  }

  const status: MigrationState['status'] = paused
    ? 'paused'
    : failedIds.length > 0
      ? 'paused'
      : mode === 'copy-all'
        ? 'completed_copy_all'
        : 'done';
  state = { ...state, status, failedIds, updatedAt: Date.now() };
  await db.saveState(state);
  if (status === 'done') {
    // Nothing internal is left to move: new encryption writes outside from now
    // on, and playback/read paths treat the external folder as home.
    await db.setTargetMode('external').catch(() => undefined);
    await setExternalRootUri(options.externalBase).catch(() => undefined);
  }
  return {
    status,
    mode,
    movedCount: state.movedCount,
    movedBytes: state.movedBytes,
    failedIds,
    total,
  };
}

/**
 * The ONE entry point the screen calls: pre-flight, then the run.
 *
 * Insufficient space BLOCKS the start with the exact missing megabytes. It never
 * silently switches to the cheaper per-file mode: that mode deletes originals as
 * it goes, and only the user may choose it.
 */
export async function startMigration(options: {
  mode: MigrationMode;
  externalBase?: string;
  io?: MigrationIo;
  db?: MigrationDb;
  onProgress?: (p: MigrationProgress) => void;
  shouldPause?: () => boolean;
}): Promise<MigrationStartResult> {
  pauseRequested = false;
  const preflight = await prepareMigration(options);
  if (!preflight.hasAccess) {
    return { ok: false, reason: 'no-access', preflight };
  }
  if (!preflight.foldersReady) {
    return { ok: false, reason: 'folders', preflight };
  }
  if (preflight.candidates.length === 0) {
    return { ok: false, reason: 'no-candidates', preflight };
  }
  if (!preflight.enoughSpace) {
    return { ok: false, reason: 'no-space', preflight };
  }
  const run = await runMigration({ ...options, externalBase: preflight.externalBase });
  return { ok: true, preflight, run };
}

/* ------------------------------------------------------------------ */
/* Option B: the explicit cleanup                                      */
/* ------------------------------------------------------------------ */

export type CleanupSkipReason =
  | 'external-missing'
  | 'size-mismatch'
  | 'row-moved'
  | 'delete-failed'
  | 'still-present';

export type CleanupSkipped = { videoId: string; reason: CleanupSkipReason };

export type CleanupResult = {
  deleted: number;
  bytes: number;
  /** Ids that were not deleted (kept for compatibility with the old shape). */
  failed: string[];
  /** The same skips with the reason the row was left alone. */
  skipped: CleanupSkipped[];
  remaining: number;
};

/**
 * «تأكيد وحذف النسخ الداخلية القديمة» — deletes the internal originals Option B
 * kept, ONE ledger entry at a time, and only when the row really points at the
 * verified external copy. Anything that cannot be proven stays.
 */
export async function confirmDeleteOldInternalCopies(
  options: { io?: MigrationIo; db?: MigrationDb } = {},
): Promise<CleanupResult> {
  const io = options.io ?? realMigrationIo;
  const db = options.db ?? realMigrationDb;
  const ledger = await db.getLedger();
  const failed: string[] = [];
  const skipped: CleanupSkipped[] = [];
  let deleted = 0;
  let bytes = 0;
  const kept: LedgerEntry[] = [];
  const skip = (entry: LedgerEntry, reason: CleanupSkipReason): void => {
    failed.push(entry.videoId);
    skipped.push({ videoId: entry.videoId, reason });
    kept.push(entry);
  };
  for (const entry of ledger) {
    if (!io.exists(entry.externalUri)) {
      // No external copy on disk: the internal one is not a duplicate, it may
      // be the only copy. Never delete it.
      skip(entry, 'external-missing');
      continue;
    }
    if (io.size(entry.externalUri) !== entry.bytes) {
      // Present but a different size: it cannot be the copy this row recorded.
      skip(entry, 'size-mismatch');
      continue;
    }
    // The row must still point at the copy that was verified: if it moved to
    // another file meanwhile, the internal one may be what it now needs.
    if (db.currentUri) {
      let current: string | null | undefined;
      try {
        current = await db.currentUri(entry.videoId);
      } catch {
        current = undefined;
      }
      // `undefined` means «cannot tell», and a null means the row is gone:
      // both keep the internal file. Only an exact match may delete it.
      if (current !== entry.externalUri) {
        skip(entry, 'row-moved');
        continue;
      }
    }
    try {
      io.remove(entry.oldInternalUri);
    } catch {
      skip(entry, 'delete-failed');
      continue;
    }
    if (io.exists(entry.oldInternalUri)) {
      skip(entry, 'still-present');
      continue;
    }
    deleted += 1;
    bytes += entry.bytes;
  }
  await db.saveLedger(kept);
  const remaining = (await db.listCandidates((await currentExternalBase()) ?? '')).length;
  if (kept.length === 0 && remaining === 0) {
    await db.setTargetMode('external').catch(() => undefined);
    const state = await db.getState();
    await db.saveState({ ...state, status: 'done', updatedAt: Date.now() });
  }
  return { deleted, bytes, failed, skipped, remaining };
}

/**
 * «نظّف الملفات المتبقية» — removes `.part` files a crash left in the external
 * folders, and reports what it freed. Never touches a finished file.
 */
export async function cleanupLeftoverParts(
  options: { externalBase?: string; io?: MigrationIo } = {},
): Promise<{ deleted: number; bytes: number }> {
  const io = options.io ?? realMigrationIo;
  const externalBase = options.externalBase ?? (await currentExternalBase()) ?? '';
  if (!externalBase) {
    return { deleted: 0, bytes: 0 };
  }
  let deleted = 0;
  let bytes = 0;
  for (const area of ['vault', 'private', 'vault-images'] as const) {
    let files: MigrationFileInfo[] = [];
    try {
      files = io.listFiles(externalDirPath(externalBase, area));
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.name.endsWith(MIGRATION_PART_SUFFIX)) {
        continue;
      }
      try {
        io.remove(file.uri);
        deleted += 1;
        bytes += file.size;
      } catch {
        // best effort: a locked file is retried next time
      }
    }
  }
  return { deleted, bytes };
}

/** Number of subfolders the neutral root must always carry. */
export const EXTERNAL_FOLDER_COUNT = EXTERNAL_SUBDIRS.length;

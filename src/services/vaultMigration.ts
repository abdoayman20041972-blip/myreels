import { openDatabase } from '../data/db';
import { toError } from '../domain/toError';
import * as videosRepo from '../data/videosRepo';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import { libraryStore } from '../state/libraryStore';
import {
  copyGalleryFileToPrivate,
  deleteFromGalleryWithSurvivors,
  deletePrivateFile,
} from './privateStore';
import { journalPendingDeletes, removePendingDeletes } from './deleteRecovery';
import { hasVideoPermission } from './permissions';
import { appendErrorLog } from '../ui/errorLog';

/**
 * v2.4 — one-time migration of PRE-EXISTING hidden videos into the vault.
 *
 * Before v2.4 "hidden" was only a presentation flag: the file stayed in the
 * phone gallery where every other app could see it. This migration turns old
 * hidden rows into REAL hidden ones: copy every file into the vault, flip the
 * rows to private, then delete the gallery originals with ONE system dialog
 * (Android 13+ asks once for the whole batch). A denied dialog rolls the whole
 * batch back and the app waits 3 days before asking again.
 */

const RETRY_AFTER_DENY_MS = 3 * 24 * 60 * 60 * 1000;

type VaultMigrationResult = {
  ran: boolean;
  moved: number;
  denied: boolean;
};

export async function migrateHiddenToVaultIfNeeded(): Promise<VaultMigrationResult> {
  const none: VaultMigrationResult = { ran: false, moved: 0, denied: false };
  const db = await openDatabase();

  const rows = (await videosRepo.getAllVideos(db)).filter(
    (v) => v.storage === 'gallery' && v.is_hidden === 1 && v.is_missing === 0,
  );
  if (rows.length === 0) {
    return none;
  }

  const lastDeny = await getSetting(db, SETTINGS_KEYS.vaultMigrationDeniedAt);
  if (lastDeny && Date.now() - Number(lastDeny) < RETRY_AFTER_DENY_MS) {
    return none;
  }
  if (!(await hasVideoPermission())) {
    return none;
  }

  // Pass 1 — copy every file into the vault and flip its row. A row that
  // fails to copy stays a gallery row (nothing is lost, we just skip it).
  // v5.7 — row.uri is the copy FALLBACK for devices where getAssetInfoAsync
  // throws for every row (EXIF re-read) — the migration used to fail there.
  const succeeded: {
    id: string;
    oldUri: string;
    oldFilename: string;
    copy: { uri: string; filename: string };
  }[] = [];
  for (const row of rows) {
    try {
      const copy = await copyGalleryFileToPrivate(row.id, row.filename, 'vault', row.uri);
      // H-07 (تقرير المرحلة 6) — journal BEFORE the row flip. The old order
      // (flip → journal) left a REAL window where a process death between
      // the two stranded the row as `private` with NO journal entry: the
      // upgrade only re-examines `storage === 'gallery'` rows, so the
      // gallery ORIGINAL stayed exposed forever with nothing tracking it.
      // Journaled-first, the boot recovery (which double-checks the row is
      // really private before finishing the delete) owns the outcome; a
      // death BEFORE the flip leaves a plain gallery row that the next run
      // retries (its orphan sandbox copy is swept by privateFileSweep).
      await journalPendingDeletes([
        {
          id: row.id,
          uri: row.uri,
          filename: row.filename,
          folderId: row.folder_id,
          isHidden: true,
        },
      ]);
      await videosRepo.convertToPrivate(db, row.id, {
        uri: copy.uri,
        filename: copy.filename,
        hidden: true,
      });
      succeeded.push({
        id: row.id,
        oldUri: row.uri,
        oldFilename: row.filename,
        copy,
      });
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[vaultMigration] copy failed for ${row.id}: ${err.message}`,
        at: Date.now(),
      });
    }
  }
  if (succeeded.length === 0) {
    return { ran: false, moved: 0, denied: false };
  }

  // Pass 2 — remove the gallery originals. One call = one system dialog on
  // Android 13+; the call is VERIFIED per id. v5.7 — PARTIAL-DELETE-SAFE:
  // the native delete can die midway, and the old all-or-nothing rollback
  // deleted the vault copies of already-deleted originals — destroying the
  // only remaining copy. Copies whose original is CONFIRMED gone stay in the
  // vault; only the SURVIVORS roll back (kept hidden, v2.5 fix).
  const deleteOutcome = await deleteFromGalleryWithSurvivors(succeeded.map((s) => s.id));
  await removePendingDeletes(succeeded.map((s) => s.id));
  const survivorIds = new Set(deleteOutcome.survivors);
  const rollBack = succeeded.filter((s) => survivorIds.has(s.id));
  const movedCount = succeeded.length - rollBack.length;
  if (rollBack.length > 0) {
    const fullDenial = movedCount === 0;
    if (fullDenial) {
      await setSetting(db, SETTINGS_KEYS.vaultMigrationDeniedAt, String(Date.now()));
    }
    for (const s of rollBack) {
      await videosRepo.revertToGallery(db, s.id, {
        uri: s.oldUri,
        filename: s.oldFilename,
        // The rows being migrated were is_hidden = 1 (pre-v2.4 hiding) — the
        // rollback must keep them hidden, not silently un-hide them (v2.5 fix).
        isHidden: true,
      });
      deletePrivateFile(s.copy.uri);
    }
    // Restore the rolled-back rows in memory too (they were flipped by
    // pass 1); the kept ones are published right below.
    const restored = new Map(libraryStore.getState().videos);
    const originals = new Map(rows.map((r) => [r.id, r]));
    for (const s of rollBack) {
      const original = originals.get(s.id);
      if (original) {
        restored.set(s.id, original);
      }
    }
    libraryStore.setState({ videos: restored });
  }

  // Success (full or partial) — publish the new uris/filenames to the
  // in-memory store for every row whose vault copy is the one that counts.
  const kept = succeeded.filter((s) => !survivorIds.has(s.id));
  const copies = new Map(kept.map((s) => [s.id, s.copy]));
  const videos = new Map(libraryStore.getState().videos);
  for (const [id, v] of videos) {
    const copy = copies.get(id);
    if (copy) {
      videos.set(id, { ...v, uri: copy.uri, filename: copy.filename, storage: 'private' });
    }
  }
  libraryStore.setState({ videos });
  return { ran: true, moved: movedCount, denied: false };
}

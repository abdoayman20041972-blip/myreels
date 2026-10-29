import type { VideoRow, VideoScanInput } from '../data/types';
import { matchNewAssetToMissing } from './relink';

/**
 * Pure scan-diff planning (plan 5.2) — no React/Expo imports, unit-testable.
 *
 * Given the assets collected from MediaStore (keyed by asset id, with the scan
 * row already carrying the resolved folder: album folder or 'unsorted') and the
 * existing DB rows, produce the write plan:
 *
 * - relinks:  a NEW asset whose fingerprint (filename + duration + size) matches
 *             exactly one ABSENT row moves that row's data to the new id.
 * - inserts:  brand-new assets that were not relinked.
 * - updates:  existing rows whose fields changed, OR rows that re-appeared while
 *             flagged is_missing (the update resets the flag — plan 4: "if it
 *             reappears, is_missing returns to 0").
 * - missingIds: rows that vanished from the scan and were not missing yet
 *             (soft flag only — rows are NEVER deleted).
 */
export type CollectedEntry = {
  scan: VideoScanInput;
  albumId: string | null;
  albumTitle: string;
};

export type SyncPlan = {
  inserts: VideoScanInput[];
  updates: VideoScanInput[];
  missingIds: string[];
  relinks: Array<{ oldId: string; scan: VideoScanInput }>;
};

/** Fields whose change requires an UPDATE (plan 5.2 point 2). */
function rowNeedsUpdate(current: VideoRow, scan: VideoScanInput): boolean {
  return (
    current.is_missing === 1 || // reappeared -> clear the soft-missing flag
    current.uri !== scan.uri ||
    current.folder_id !== scan.folder_id ||
    current.duration_ms !== scan.duration_ms ||
    current.width !== scan.width ||
    current.height !== scan.height ||
    current.file_modified_at !== scan.file_modified_at
  );
}

export function planSync(
  collected: ReadonlyMap<string, CollectedEntry>,
  existing: readonly VideoRow[],
): SyncPlan {
  const existingById = new Map(existing.map((v) => [v.id, v]));
  const presentIds = new Set(collected.keys());

  // Rows absent from the gallery scan are relink candidates (regardless of the
  // current is_missing flag: a row may have gone missing in an earlier sync).
  const absentRows = existing.filter((v) => !presentIds.has(v.id));

  // Pass 1 — relink: match NEW assets to absent rows by fingerprint. Each
  // absent row can be consumed at most once; an ambiguous fingerprint (two
  // candidate rows) never relinks (plan 8.2).
  const relinks: SyncPlan['relinks'] = [];
  const consumedNewIds = new Set<string>();
  const consumedOldIds = new Set<string>();
  for (const [assetId, entry] of collected) {
    if (existingById.has(assetId)) {
      continue;
    }
    const match = matchNewAssetToMissing(
      {
        filename: entry.scan.filename,
        durationMs: entry.scan.duration_ms,
        width: entry.scan.width,
        height: entry.scan.height,
      },
      absentRows.filter((row) => !consumedOldIds.has(row.id)),
    );
    if (match) {
      relinks.push({ oldId: match.id, scan: entry.scan });
      consumedNewIds.add(assetId);
      consumedOldIds.add(match.id);
    }
  }

  // Pass 2 — classify the rest.
  const inserts: VideoScanInput[] = [];
  const updates: VideoScanInput[] = [];
  for (const [assetId, entry] of collected) {
    if (consumedNewIds.has(assetId)) {
      continue;
    }
    const current = existingById.get(assetId);
    if (!current) {
      inserts.push(entry.scan);
      continue;
    }
    if (rowNeedsUpdate(current, entry.scan)) {
      updates.push(entry.scan);
    }
  }

  // Pass 3 — soft-flag rows that disappeared (never delete; plan 4).
  const missingIds = absentRows
    .filter((v) => v.is_missing === 0 && !consumedOldIds.has(v.id))
    .map((v) => v.id);

  return { inserts, updates, missingIds, relinks };
}

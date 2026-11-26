import type { VideoRow, VideoScanInput } from '../data/types';
import { fingerprintOf, fingerprintOfRow } from './relink';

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

type SyncPlan = {
  inserts: VideoScanInput[];
  updates: VideoScanInput[];
  missingIds: string[];
  relinks: { oldId: string; scan: VideoScanInput }[];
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
  /** Rows that must never be relink sources (e.g. videos sitting in the
   *  in-app trash: their trash entry is keyed by the row id, so relinking
   *  the row to another asset would orphan the trash entry and make the
   *  restore fail for good). */
  noRelinkIds: ReadonlySet<string> = new Set(),
): SyncPlan {
  const existingById = new Map(existing.map((v) => [v.id, v]));
  const presentIds = new Set(collected.keys());

  // Rows absent from the gallery scan are relink candidates (regardless of the
  // current is_missing flag: a row may have gone missing in an earlier sync).
  const absentRows = existing.filter((v) => !presentIds.has(v.id));
  const relinkableRows = absentRows.filter((v) => !noRelinkIds.has(v.id));

  // Pass 1 — relink: match NEW assets to absent rows by fingerprint. Each
  // absent row can be consumed at most once; an ambiguous fingerprint (two
  // candidate rows) never relinks (plan 8.2).
  const relinks: SyncPlan['relinks'] = [];
  const consumedNewIds = new Set<string>();
  const consumedOldIds = new Set<string>();
  // A-19 — index the absent rows by fingerprint ONCE. The old pass re-ran
  // `absentRows.filter(...)` per new asset and re-hashed every row each
  // time: O(assets x rows), a multi-second UI freeze when many MediaStore
  // ids changed at once (SD-card move, gallery restore). The Map makes the
  // pass O(assets + rows) with the exact same matching rule: a fingerprint
  // bucket with more than one unconsumed row is ambiguous and never
  // relinks, and each row is still consumed at most once.
  const absentByFingerprint = new Map<string, VideoRow[]>();
  for (const row of relinkableRows) {
    const fp = fingerprintOfRow(row);
    const bucket = absentByFingerprint.get(fp);
    if (bucket) {
      bucket.push(row);
    } else {
      absentByFingerprint.set(fp, [row]);
    }
  }
  for (const [assetId, entry] of collected) {
    if (existingById.has(assetId)) {
      continue;
    }
    const fp = fingerprintOf({
      filename: entry.scan.filename,
      durationMs: entry.scan.duration_ms,
      width: entry.scan.width,
      height: entry.scan.height,
    });
    const candidates = absentByFingerprint.get(fp);
    if (!candidates) {
      continue;
    }
    let match: VideoRow | null = null;
    let candidateCount = 0;
    for (const row of candidates) {
      if (!consumedOldIds.has(row.id)) {
        candidateCount += 1;
        match = row;
      }
    }
    if (candidateCount === 1 && match) {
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

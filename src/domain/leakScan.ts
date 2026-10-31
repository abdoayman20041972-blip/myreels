import type { VideoRow } from '../data/types';
import { fingerprintOf, type FingerprintAsset } from './relink';

/**
 * v3.2 — gallery-leak scan (root fix for the Google-Photos exposure).
 *
 * A "leak" is a LIVE MediaStore asset that is the original of a row the app
 * believes is private (vault / خاص بالتطبيق): the copy-then-delete move
 * finished its copy but the gallery original survived (a deleteAssetsAsync
 * `false` that older builds silently ignored, a process death during the
 * system confirm dialog, an OEM quirk…). The app shows the sandbox copy while
 * Google Photos (and every other app) still sees the original.
 *
 * Detection, most precise first:
 *  - by id:         private rows KEEP their original MediaStore asset id, so
 *                   an asset with exactly that id is the surviving original.
 *  - by fingerprint: a re-saved/re-indexed original gets a NEW id; it is only
 *                   matched when EXACTLY ONE private row shares its
 *                   filename+duration+dims fingerprint (ambiguous → never
 *                   flagged). Link downloads ('dl_' ids) are excluded — a
 *                   gallery file that happens to match a download is the
 *                   user's own file, not our original to delete.
 *
 * PURE logic — no React/Expo imports, fully unit-testable.
 */

export type LeakEntry = {
  /** The private row whose original is exposed. */
  videoId: string;
  /** The live MediaStore asset id that must be deleted to seal the leak. */
  assetId: string;
  /** How the leak was detected. */
  by: 'id' | 'fingerprint';
};

/** Scan collected assets against ALL db rows (gallery AND private). */
export function findLeakedOriginals(
  collected: ReadonlyMap<string, FingerprintAsset>,
  rows: readonly VideoRow[],
): LeakEntry[] {
  const privateRows = rows.filter((r) => r.storage === 'private' && r.is_missing === 0);
  const byId = new Map(privateRows.map((r) => [r.id, r]));
  const leaks: LeakEntry[] = [];

  // Pass 1 — exact id matches (the common case: the batch delete failed).
  for (const assetId of collected.keys()) {
    const row = byId.get(assetId);
    if (row) {
      leaks.push({ videoId: row.id, assetId, by: 'id' });
    }
  }

  // Pass 2 — fingerprint matches for assets whose id is unknown to the DB
  // (the original was re-saved, or the row was relinked away from it —
  // exactly the shape the duplicate-row bug produces). An asset that already
  // HAS a row of its own is a gallery video in its own right, never our
  // original to delete — even when a private row happens to share its
  // fingerprint. Only an UNAMBIGUOUS single candidate is ever flagged.
  const allRowIds = new Set(rows.map((r) => r.id));
  const fpIndex = new Map<string, VideoRow[]>();
  for (const r of privateRows) {
    if (r.id.startsWith('dl_')) {
      continue; // link downloads never own a gallery original
    }
    const fp = fingerprintOf({
      filename: r.filename,
      durationMs: r.duration_ms,
      width: r.width,
      height: r.height,
    });
    const bucket = fpIndex.get(fp);
    if (bucket) {
      bucket.push(r);
    } else {
      fpIndex.set(fp, [r]);
    }
  }
  for (const [assetId, asset] of collected) {
    if (byId.has(assetId) || allRowIds.has(assetId)) {
      continue; // matched exactly, or it IS some row's own asset
    }
    const matches = fpIndex.get(fingerprintOf(asset));
    if (matches && matches.length === 1) {
      leaks.push({ videoId: matches[0].id, assetId, by: 'fingerprint' });
    }
  }
  return leaks;
}

/**
 * Removes leaked assets from a sync plan's insert list — a surviving original
 * must NEVER become an independent library row (that is exactly how the
 * "duplicate video, one with sound one without" bug was born). Updates are
 * unaffected: leaked ids are never ids of gallery rows for them.
 */
export function dropLeakedInserts<T extends { id: string }>(
  inserts: readonly T[],
  leaks: readonly LeakEntry[],
): T[] {
  const leaked = new Set(leaks.map((l) => l.assetId));
  if (leaked.size === 0) {
    return [...inserts];
  }
  return inserts.filter((i) => !leaked.has(i.id));
}

import type { VideoRow } from '../data/types';

/**
 * Relink fingerprints (plan 5.2) — PURE logic.
 * A moved/renamed file is matched by filename + duration + width + height.
 */

export type FingerprintAsset = {
  filename: string;
  durationMs: number;
  width: number | null;
  height: number | null;
};

export function fingerprintOf(asset: FingerprintAsset): string {
  return `${asset.filename}|${asset.durationMs}|${asset.width ?? 0}|${asset.height ?? 0}`;
}

export function fingerprintOfRow(row: VideoRow): string {
  return fingerprintOf({
    filename: row.filename,
    durationMs: row.duration_ms,
    width: row.width,
    height: row.height,
  });
}

/**
 * Match a NEW asset to exactly ONE missing row. Returns:
 * - the matched row when exactly one candidate matches (relink),
 * - null when there is no match or the match is ambiguous (>1 candidates).
 */
export function matchNewAssetToMissing(
  asset: FingerprintAsset,
  missingRows: readonly VideoRow[],
): VideoRow | null {
  const fp = fingerprintOf(asset);
  const candidates = missingRows.filter((row) => fingerprintOfRow(row) === fp);
  if (candidates.length === 1) {
    return candidates[0];
  }
  return null;
}

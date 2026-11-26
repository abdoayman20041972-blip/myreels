import type { VideoRow } from '../data/types';

/** Prompt 3.2 — duplicate detection rules (pure). */

export const SAMPLE_BYTES = 32 * 1024;

/** The three sampled byte ranges of a file: start, middle, end. Files that
 *  fit in one sample are read whole. */
export function samplePositions(
  size: number,
  chunk: number = SAMPLE_BYTES,
): { position: number; length: number }[] {
  if (!(size > 0)) {
    return [];
  }
  if (size <= chunk * 3) {
    return [{ position: 0, length: size }];
  }
  const mid = Math.max(chunk, Math.floor(size / 2 - chunk / 2));
  return [
    { position: 0, length: chunk },
    { position: mid, length: chunk },
    { position: size - chunk, length: chunk },
  ];
}

/** Cheap key: same size + duration + resolution. */
function candidateKey(v: VideoRow): string | null {
  if (v.size_bytes == null || v.size_bytes <= 0 || v.duration_ms <= 0) {
    return null;
  }
  return `${v.size_bytes}|${v.duration_ms}|${v.width ?? 0}x${v.height ?? 0}`;
}

/** Videos that share a cheap key with at least one other video. Hidden and
 *  missing videos are never considered (the vault stays out of this). */
export function candidateGroups(videos: Iterable<VideoRow>): VideoRow[][] {
  const map = new Map<string, VideoRow[]>();
  for (const v of videos) {
    if (v.is_missing === 1 || v.is_hidden === 1 || v.is_encrypted === 1) {
      continue; // encrypted files hold ciphertext (random nonce): never equal
    }
    const key = candidateKey(v);
    if (key == null) {
      continue;
    }
    const list = map.get(key);
    if (list) {
      list.push(v);
    } else {
      map.set(key, [v]);
    }
  }
  return [...map.values()].filter((g) => g.length > 1);
}

export type DuplicateGroup = {
  /** Stable key (the fingerprint). */
  key: string;
  videos: VideoRow[];
  /** The id kept by default (the oldest file). */
  keepId: string;
};

/** The default survivor: the oldest file, then the earliest added. */
export function defaultKeepId(videos: readonly VideoRow[]): string {
  const sorted = [...videos].sort(
    (a, b) =>
      a.file_created_at - b.file_created_at ||
      a.added_to_library_at - b.added_to_library_at ||
      a.id.localeCompare(b.id),
  );
  return sorted[0].id;
}

/** Splits candidate groups by fingerprint; videos without one are dropped. */
export function buildDuplicateGroups(
  candidates: readonly VideoRow[][],
  fingerprints: ReadonlyMap<string, string>,
): DuplicateGroup[] {
  const out: DuplicateGroup[] = [];
  for (const group of candidates) {
    const byPrint = new Map<string, VideoRow[]>();
    for (const v of group) {
      const fp = fingerprints.get(v.id);
      if (!fp) {
        continue;
      }
      const list = byPrint.get(fp);
      if (list) {
        list.push(v);
      } else {
        byPrint.set(fp, [v]);
      }
    }
    for (const [fp, videos] of byPrint) {
      if (videos.length > 1) {
        out.push({ key: `${candidateKey(videos[0])}|${fp}`, videos, keepId: defaultKeepId(videos) });
      }
    }
  }
  return out;
}

/** Ids to delete when `keepId` survives. */
export function extraIds(group: DuplicateGroup): string[] {
  return group.videos.filter((v) => v.id !== group.keepId).map((v) => v.id);
}

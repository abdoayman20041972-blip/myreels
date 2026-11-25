import type { VideoRow } from '../data/types';
import { sortVideos, type SortMode } from './videoSort';

/** Every choice in the folder sort sheet. */
export type FolderSortMode =
  | SortMode
  | 'shortest'
  | 'largest'
  | 'smallest'
  | 'mostPlayed'
  | 'random';

/** Sheet order: the eight the user asked for, then the older name sort. */
export const FOLDER_SORT_OPTIONS: readonly FolderSortMode[] = [
  'newest',
  'oldest',
  'shortest',
  'duration', // longest
  'largest',
  'smallest',
  'mostPlayed',
  'random',
  'name',
] as const;

const VALID = new Set<string>(FOLDER_SORT_OPTIONS);

/** Parse a stored value; anything unknown falls back to 'newest'. */
export function parseFolderSortMode(raw: unknown): FolderSortMode {
  return typeof raw === 'string' && VALID.has(raw) ? (raw as FolderSortMode) : 'newest';
}

type Sortable = Pick<VideoRow, 'id' | 'filename' | 'file_created_at' | 'duration_ms'> & {
  custom_name?: string | null;
  size_bytes?: number | null;
};

export type SortContext = {
  /** Total watch time per video id (ms). Missing = never played. */
  watchTotals?: ReadonlyMap<string, number>;
  /** Seed for 'random': a new seed on every screen open reshuffles. */
  seed?: number;
};

/** Small deterministic PRNG (mulberry32), so a seed gives a fixed shuffle. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sortFolderVideos<T extends Sortable>(
  list: readonly T[],
  mode: FolderSortMode,
  ctx: SortContext = {},
): T[] {
  const tie = (a: T, b: T): number => b.file_created_at - a.file_created_at || (a.id < b.id ? -1 : 1);
  switch (mode) {
    case 'shortest':
      return [...list].sort((a, b) => a.duration_ms - b.duration_ms || tie(a, b));
    case 'largest':
      // Unknown sizes sink to the end in both directions.
      return [...list].sort((a, b) => {
        if (a.size_bytes == null || b.size_bytes == null) {
          return a.size_bytes == null && b.size_bytes == null ? tie(a, b) : a.size_bytes == null ? 1 : -1;
        }
        return b.size_bytes - a.size_bytes || tie(a, b);
      });
    case 'smallest':
      return [...list].sort((a, b) => {
        if (a.size_bytes == null || b.size_bytes == null) {
          return a.size_bytes == null && b.size_bytes == null ? tie(a, b) : a.size_bytes == null ? 1 : -1;
        }
        return a.size_bytes - b.size_bytes || tie(a, b);
      });
    case 'mostPlayed': {
      const totals = ctx.watchTotals;
      return [...list].sort(
        (a, b) => (totals?.get(b.id) ?? 0) - (totals?.get(a.id) ?? 0) || tie(a, b),
      );
    }
    case 'random': {
      const rand = mulberry32(ctx.seed ?? 1);
      const out = [...list];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    }
    default:
      return sortVideos(list, mode);
  }
}

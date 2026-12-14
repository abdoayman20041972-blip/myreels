import type { VideoRow } from '../data/types';
import { sortVideos, type SortMode } from './videoSort';

/** Every choice in the folder sort sheet. */
export type FolderSortMode =
  | SortMode
  | 'shortest'
  | 'largest'
  | 'smallest'
  | 'mostPlayed'
  | 'random'
  | 'manual';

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
  // 8.2.0 — the order HE sets with the up/down buttons.
  'manual',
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

type SortContext = {
  /** Total watch time per video id (ms). Missing = never played. */
  watchTotals?: ReadonlyMap<string, number>;
  /** Seed for 'random': a new seed on every screen open reshuffles. */
  seed?: number;
  /** 8.2.0 — the saved manual order for 'manual' (video ids, first = top). */
  manualOrder?: readonly string[];
};

/**
 * 8.2.0 — moves `id` one step up (-1) or down (+1) INSIDE its own section.
 *
 * `list` is the DISPLAYED order (regular section first, then the app-only
 * section, exactly what the grid draws) and `section` is the ids of the
 * section `id` lives in. The swap happens between neighbours in `section`,
 * but it is applied to `list`, so a saved order always round-trips through
 * the grid: the folder is sectioned, and a position only ever means a
 * position inside its own section.
 *
 * Returns null when the video cannot move (first/last of its section, or an
 * id that is not in the section) — the caller saves nothing then.
 */
export function moveInSection(
  list: readonly string[],
  section: readonly string[],
  id: string,
  direction: -1 | 1,
): string[] | null {
  const at = section.indexOf(id);
  if (at < 0) {
    return null;
  }
  const neighbourAt = at + direction;
  if (neighbourAt < 0 || neighbourAt >= section.length) {
    return null;
  }
  const neighbour = section[neighbourAt];
  const a = list.indexOf(id);
  const b = list.indexOf(neighbour);
  if (a < 0 || b < 0) {
    return null;
  }
  const next = [...list];
  next[a] = neighbour;
  next[b] = id;
  return next;
}

/**
 * 8.2.0 — DRAG: put `id` where `targetId` sits, inside their shared section.
 *
 * Same rules as moveInSection (the folder grid is sectioned, so a position
 * only means a position inside its own section) but it jumps straight to the
 * drop position instead of one neighbour. The section's own slots are the only
 * ones rewritten, so the other section keeps its exact places.
 *
 * Returns null when the move is meaningless (same id, ids in different
 * sections, an id that is not in the section) — the caller saves nothing then.
 */
export function moveToInSection(
  list: readonly string[],
  section: readonly string[],
  id: string,
  targetId: string,
): string[] | null {
  if (id === targetId) {
    return null;
  }
  const from = section.indexOf(id);
  const to = section.indexOf(targetId);
  if (from < 0 || to < 0) {
    return null;
  }
  const slots: number[] = [];
  for (const sectionId of section) {
    const slot = list.indexOf(sectionId);
    if (slot < 0) {
      return null;
    }
    slots.push(slot);
  }
  const reordered = [...section];
  const [moved] = reordered.splice(from, 1);
  if (moved == null) {
    return null;
  }
  reordered.splice(to, 0, moved);
  const next = [...list];
  slots.forEach((slot, index) => {
    next[slot] = reordered[index] as string;
  });
  return next;
}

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
    case 'manual': {
      // 8.2.0 — his order, and a video with NO saved position is NEW: it
      // lands at the TOP (newest first among the new ones), so an import or
      // a fresh recording is never buried at the bottom of the folder.
      const position = new Map<string, number>();
      (ctx.manualOrder ?? []).forEach((id, index) => {
        if (!position.has(id)) {
          position.set(id, index);
        }
      });
      const placed = list.filter((v) => position.has(v.id));
      const fresh = list.filter((v) => !position.has(v.id));
      placed.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
      fresh.sort(tie);
      return [...fresh, ...placed];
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

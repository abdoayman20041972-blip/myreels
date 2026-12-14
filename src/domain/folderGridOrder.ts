import type { VideoRow } from '../data/types';
import { sortFolderVideos, type FolderSortMode } from './advancedSort';
import { partitionAppOnly } from './videoSort';
import { videoMatchesLibraryFilter, type LibraryFilter } from './libraryFilter';

/**
 * 8.2.1 — THE folder grid's order: ONE source of truth.
 *
 * The bug it fixes: the screen built ONE flat sorted list and handed it to two
 * different consumers. The grid does not draw that list as-is — with
 * `separateAppOnly` it draws the gallery rows first, then a divider, then the
 * «خاص بالتطبيق» rows (VideoGrid partitions the input). The feed was staged
 * from the FLAT list instead. So in any folder that mixes gallery rows and
 * app-only rows, the player's order was a different order from the grid's, and
 * the video he tapped was not the position he tapped it from.
 *
 * This function is the whole rule, in the order the user SEES:
 *   1. filter (الكل / غير مشاهد / المعجب بها),
 *   2. sort (the nine modes),
 *   3. the app-only section last, exactly where the grid draws its divider.
 *
 * Both the grid and the staged feed queue read it, so they cannot drift: the
 * grid's own partition of this list is a no-op (see folderGridOrder.test).
 */
export type FolderGridContext = {
  /** Total watch time per video id (the «الأكثر تشغيلًا» sort). */
  watchTotals?: ReadonlyMap<string, number>;
  /** Seed for «عشوائي» — one per screen open, so both consumers shuffle alike. */
  seed?: number;
};

export function buildFolderGridOrder<T extends VideoRow>(
  videos: readonly T[],
  filter: LibraryFilter,
  sort: FolderSortMode,
  ctx: FolderGridContext = {},
): T[] {
  const filtered =
    filter === 'all' ? [...videos] : videos.filter((v) => videoMatchesLibraryFilter(v, filter));
  const sorted = sortFolderVideos(filtered, sort, ctx);
  const { regular, appOnly } = partitionAppOnly(sorted);
  return [...regular, ...appOnly];
}

export type LibraryFilter = 'all' | 'unseen' | 'liked';

type Entry = { id: string; variant: string; counts: { total: number; unseen: number } };

/**
 * Filter the library's folder cards (the capsules under the search bar).
 * - all: everything.
 * - unseen: cards that still hold unseen videos (vault/hidden cards drop out).
 * - liked: the liked card plus real folders that contain a liked video.
 */
export function filterFolderEntries<T extends Entry>(
  entries: readonly T[],
  filter: LibraryFilter,
  likedFolderIds: ReadonlySet<string>,
): T[] {
  if (filter === 'all') {
    return [...entries];
  }
  if (filter === 'unseen') {
    return entries.filter((e) => e.variant !== 'hidden' && e.variant !== 'images' && e.counts.unseen > 0);
  }
  return entries.filter((e) => e.variant === 'liked' || (e.variant === 'folder' && likedFolderIds.has(e.id)));
}

/** Folder ids that hold at least one visible liked video. */
export function likedFolderIdsOf(
  videos: Iterable<{ folder_id: string; liked: 0 | 1; is_missing: 0 | 1; is_hidden: 0 | 1 }>,
): Set<string> {
  const out = new Set<string>();
  for (const v of videos) {
    if (v.liked === 1 && v.is_missing === 0 && v.is_hidden === 0) {
      out.add(v.folder_id);
    }
  }
  return out;
}

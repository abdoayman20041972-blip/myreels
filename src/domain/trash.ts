/** Prompt 3 — pure rules of the in-app trash. */

const TRASH_DAYS = 7;
export const TRASH_RETENTION_MS = TRASH_DAYS * 24 * 60 * 60 * 1000;

export type TrashItem = {
  video_id: string;
  trash_uri: string;
  filename: string;
  original_storage: 'gallery' | 'private';
  original_uri: string;
  size_bytes: number | null;
  deleted_at: number;
};

/** Milliseconds left before the item is purged (0 = expired). */
export function trashRemainingMs(deletedAt: number, now: number): number {
  return Math.max(0, deletedAt + TRASH_RETENTION_MS - now);
}

/** Whole days left, rounded UP (so a fresh item reads 7, the last day reads 1). */
export function trashDaysLeft(deletedAt: number, now: number): number {
  return Math.ceil(trashRemainingMs(deletedAt, now) / (24 * 60 * 60 * 1000));
}

/** Items whose 7 days are over. */
export function expiredTrashItems(items: readonly TrashItem[], now: number): TrashItem[] {
  return items.filter((i) => trashRemainingMs(i.deleted_at, now) === 0);
}

/** Which private area a private file belonged to, from its uri. A restored
 *  private file goes back where it came from (vault stays hidden).
 *
 *  L7 (review) — 'downloads' is never a landing area any more.
 *  legacyDownloadRemoval.purgeLegacyDownloads() deletes the myreels-downloads
 *  directory at EVERY boot (the download feature is gone), so a restore that
 *  answered 'downloads' moved the file into a folder the next launch wiped:
 *  the restore reported success and the video was gone by morning. Files from
 *  that dead area land in 'private' (app-only, still visible in the reels),
 *  which is the area a download lived in anyway. */
export function areaFromUri(uri: string): 'vault' | 'private' {
  if (uri.includes('/myreels-vault/')) {
    return 'vault';
  }
  return 'private';
}

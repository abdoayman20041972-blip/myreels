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

/** L12 (review) — the longest gap between two launches we are willing to
 *  believe. Anything longer is treated as the clock having been moved, not as
 *  the phone having been off. */
export const MAX_PLAUSIBLE_CLOCK_STEP_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * L12 (review) — does `now` look like the wall clock was moved rather than
 * time passing?
 *
 * The boot purge used to trust Date.now() outright, so one forward jump (a
 * manual clock change, a bad NTP correction, a device that boots years in the
 * future before syncing) made every trashed video look 7 days old and the
 * purge deleted the lot. A backwards step is just as untrustworthy. No usable
 * previous reading (first run) is not a jump.
 */
export function clockLooksJumped(lastCheck: number, now: number): boolean {
  if (!Number.isFinite(lastCheck) || lastCheck <= 0) {
    return false;
  }
  const step = now - lastCheck;
  return step < 0 || step > MAX_PLAUSIBLE_CLOCK_STEP_MS;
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

import { pickContinueVideo } from '@/domain/continueWatching';
import { isLibraryVisible } from '@/domain/visibility';
import { useLibraryStore } from '@/state/libraryStore';
import { useLockStore } from '@/state/lockStore';
import { warmBeforeUnlock } from '@/services/playbackWindow';
import type { VideoRow } from '@/data/types';

/**
 * 8.2.0 — which video to decrypt before the password.
 *
 * «أكمل المشاهدة» is what he usually opens first, so that is the pick when it
 * is an ENCRYPTED video; otherwise the newest encrypted one. A non-encrypted
 * candidate is skipped: there is nothing to prepare for it, the gallery file
 * plays as it is.
 *
 * 8.2.0 — BEST EFFORT, and honest about it: the general feed keeps its
 * per-open random order (his choice), so which video it opens first cannot be
 * known in advance. This prepares a likely video, not a guaranteed one, and
 * nothing in the UI claims the first video is ready.
 *
 * Pure and exported so the choice is unit-tested on its own.
 */
export function pickWarmCandidate(videos: Iterable<VideoRow>): VideoRow | null {
  const all = [...videos];
  const continued = pickContinueVideo(all);
  if (continued && continued.is_encrypted === 1) {
    return continued;
  }
  let newest: VideoRow | null = null;
  for (const v of all) {
    if (v.is_encrypted !== 1 || !isLibraryVisible(v) || v.is_missing === 1) {
      continue;
    }
    if (newest == null || v.file_created_at > newest.file_created_at) {
      newest = v;
    }
  }
  return newest;
}

/**
 * Starts the warm decrypt for the likely first video. Returns its id, or null
 * when nothing was warmed (no lock, nothing encrypted, or the library is not
 * hydrated yet).
 *
 * Only while LOCKED: with no password in front of the app there is nothing to
 * prepare in advance — the feed's own window decrypts on demand.
 */
export function warmFirstVideoBeforeUnlock(): string | null {
  if (!useLockStore.getState().locked) {
    return null;
  }
  const candidate = pickWarmCandidate(useLibraryStore.getState().videos.values());
  if (!candidate) {
    return null;
  }
  warmBeforeUnlock([{ id: candidate.id, encUri: candidate.uri }]);
  return candidate.id;
}

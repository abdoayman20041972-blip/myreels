import { pickContinueVideo } from '@/domain/continueWatching';
import { generalQueueHeadId } from '@/state/feedStore';
import { isLibraryVisible } from '@/domain/visibility';
import { useLibraryStore } from '@/state/libraryStore';
import { useLockStore } from '@/state/lockStore';
import { warmBeforeUnlock } from '@/services/playbackWindow';
import type { VideoRow } from '@/data/types';

/**
 * 8.2.0 — which video to decrypt before the password.
 *
 * «أكمل المشاهدة» is what he usually opens first, so that is the pick when it
 * is an ENCRYPTED video; otherwise the newest encrypted one (the feed's own
 * default order). A non-encrypted candidate is skipped: there is nothing to
 * prepare for it, the gallery file plays as it is.
 *
 * Pure and exported so the choice is unit-tested on its own.
 */
export function pickWarmCandidate(videos: Iterable<VideoRow>): VideoRow | null {
  const all = [...videos];
  // 8.2.0 — THE feed's own first video, computed by the feed (same filter,
  // same session seed, same hideWatched rule), so the copy that is prepared is
  // the copy the feed asks for. «أكمل المشاهدة» was a guess that the feed
  // usually did not honour.
  const headId = generalQueueHeadId();
  const head = headId ? all.find((v) => v.id === headId) : undefined;
  if (head && head.is_encrypted === 1) {
    return head;
  }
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

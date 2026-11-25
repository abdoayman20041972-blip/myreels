import type { VideoRow } from '@/data/types';
import { isLibraryVisible } from '@/domain/visibility';

/** Progress 0..1 of a started video; null when it was never started or is done. */
export function startedFraction(v: Pick<VideoRow, 'watched_ms' | 'duration_ms'>): number | null {
  if (!(v.watched_ms > 0) || !(v.duration_ms > 0)) {
    return null;
  }
  const f = v.watched_ms / v.duration_ms;
  return f > 0 && f < 0.97 ? f : null;
}

/**
 * The video to offer under «أكمل المشاهدة»: the visible, started-but-not-
 * finished video that was seen most recently. Null hides the card.
 */
export function pickContinueVideo(videos: Iterable<VideoRow>): VideoRow | null {
  let best: VideoRow | null = null;
  for (const v of videos) {
    if (!isLibraryVisible(v) || startedFraction(v) == null) {
      continue;
    }
    if (best == null || (v.seen_at ?? 0) > (best.seen_at ?? 0)) {
      best = v;
    }
  }
  return best;
}

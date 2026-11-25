/**
 * Prompt 4 — "open this video at 0:14". A screen that is about to push a
 * feed route leaves the target here; the video's player takes it on its
 * first ready and jumps there (instead of the usual resume position).
 */
let pending: { videoId: string; ms: number } | null = null;

export function setPendingSeek(videoId: string, ms: number): void {
  pending = { videoId, ms };
}

/** Returns (and clears) the pending jump for this video, if any. */
export function takePendingSeek(videoId: string): number | null {
  if (pending && pending.videoId === videoId) {
    const ms = pending.ms;
    pending = null;
    return ms;
  }
  return null;
}

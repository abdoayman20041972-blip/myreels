/**
 * 8.0.0 — size-aware budget for the decrypted-copy window. PURE.
 *
 * Every decrypted copy is a full plaintext file in the cache, so the window
 * (up to 7 copies with the 3+3 preset) must not be allowed to eat the disk
 * when videos are big.
 * Only PREFETCHED neighbours are limited here; the video the user is looking
 * at is always attempted (and fails with a clear 'no-space' if it truly does
 * not fit, see decryptVideoFile).
 */
const MIB = 1024 * 1024;

/** A single video above this is never prefetched (only decrypted on demand). */
export const PREFETCH_MAX_VIDEO_BYTES = 400 * MIB;
/** All decrypted copies together (current + neighbours) stay under this. */
export const PREFETCH_TOTAL_BYTES = 1024 * MIB;
/** Free space that must remain AFTER a prefetch finishes. */
export const PREFETCH_FREE_RESERVE_BYTES = 256 * MIB;

export type PrefetchInput = {
  /** Size of the video's encrypted file (>= the decrypted copy). */
  videoBytes: number;
  /** Sum of the sizes of the copies already decrypted (ready) in the window. */
  heldBytes: number;
  /** Free disk space right now; NaN when unknown. */
  freeBytes: number;
};

/** May this neighbour be decrypted in the background? Unknown size or unknown
 *  free space answers no: a prefetch is optional, never worth a guess. */
export function canPrefetch({ videoBytes, heldBytes, freeBytes }: PrefetchInput): boolean {
  if (!Number.isFinite(videoBytes) || !(videoBytes > 0)) {
    return false;
  }
  if (!Number.isFinite(freeBytes) || !Number.isFinite(heldBytes)) {
    return false;
  }
  if (videoBytes > PREFETCH_MAX_VIDEO_BYTES) {
    return false;
  }
  if (heldBytes + videoBytes > PREFETCH_TOTAL_BYTES) {
    return false;
  }
  return freeBytes - videoBytes >= PREFETCH_FREE_RESERVE_BYTES;
}

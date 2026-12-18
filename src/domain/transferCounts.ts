/**
 * 8.3.4 — the two numbers on the storage screen measure different things, and
 * the screen used to print them as if they were the same census.
 *
 *  - «تم النقل · 263» was `movedCount`: a STORED counter written while a run
 *    was switching rows. It never changes afterwards, it never decreases when
 *    a video is deleted, and a video that was already outside when it was
 *    encrypted can never be counted by it. It is history.
 *  - «مشفّر 269 من 269» is a LIVE census of encrypted app-only rows.
 *
 * This turns the stored history plus the live reads into the sentences the
 * screen shows: how many encrypted videos are outside right now, and how many
 * were encrypted after the last move (so nobody reads a 6-video gap as six
 * lost files).
 *
 * PURE — no React/Expo imports.
 */

export type TransferCountsInput = {
  /** The stored counter of files the migration itself switched, or null when
   *  the recorded state could not be read (then nothing causal is claimed). */
  movedCount: number | null;
  movedBytes: number;
  /** Encrypted present app-private rows, or null when the count could not be read. */
  encryptedPrivate: number | null;
  /** Rows that still look like migration candidates, or null when unknown. */
  candidates: number | null;
};

export type TransferCounts = {
  moved: number;
  movedBytes: number;
  /** Encrypted rows whose file is already outside the app, or null when unknown. */
  outside: number | null;
  /**
   * Encrypted after the last recorded move (outside − moved), or null when it
   * cannot be said. Zero means the two numbers agree.
   */
  afterLastMove: number | null;
  /**
   * True when the stored counter is larger than the live set: it is history
   * that includes files which have since been deleted, decrypted or moved
   * again, so a gap in this direction must never be read as a problem.
   */
  movedExceedsLive: boolean;
};

function count(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.floor(value));
}

export function describeTransferCounts(input: TransferCountsInput): TransferCounts {
  const movedKnown = count(input.movedCount);
  const moved = movedKnown ?? 0;
  const encryptedPrivate = count(input.encryptedPrivate);
  const candidates = count(input.candidates);

  const outside =
    encryptedPrivate == null || candidates == null
      ? null
      : Math.max(0, encryptedPrivate - candidates);

  // The counter is compared with what is actually OUTSIDE, not with the whole
  // encrypted set: the videos still waiting to move were never counted by it.
  const movedExceedsLive = outside != null && moved > outside;

  // The gap is only meaningful in one direction — encrypted AFTER the counter
  // was written — and only when the counter itself was readable.
  const afterLastMove =
    outside == null || movedKnown == null || movedExceedsLive
      ? null
      : Math.max(0, outside - moved);

  return { moved, movedBytes: Math.max(0, input.movedBytes), outside, afterLastMove, movedExceedsLive };
}

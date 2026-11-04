/**
 * v4.1 — adaptive buffering for LONG videos (pure logic).
 *
 * The v3.2 policy was one-size-fits-all: 30s forward buffer, resume after
 * 1.5s. Fine for reels, too tight for a 2h movie where every mid-playback
 * stall is a scene freeze. expo-video only allows setting bufferOptions as a
 * whole, so the policy is derived from the KNOWN duration (the DB row's
 * duration_ms) instead of waiting for the player to load its metadata.
 *
 * - SHORT videos (< LONG_VIDEO_MS): keep the v3.2 values exactly — fast
 *   channel switch between reels matters more than cushion depth.
 * - LONG videos: 90s forward cushion and resume playback only after 3s of
 *   buffer, so a seek into an unbuffered region doesn't stutter twice.
 */

/** From this duration on, a video counts as "long" (10 minutes). */
export const LONG_VIDEO_MS = 10 * 60 * 1000;

/** Buffer cushion for short videos (v3.2 values, unchanged). */
export const SHORT_FORWARD_BUFFER_S = 30;
export const SHORT_MIN_BUFFER_S = 1.5;
/** Deeper cushion for long videos. */
export const LONG_FORWARD_BUFFER_S = 90;
export const LONG_MIN_BUFFER_S = 3;

export type BufferPolicy = {
  preferredForwardBufferDuration: number;
  minBufferForPlayback: number;
  prioritizeTimeOverSizeThreshold: boolean;
};

export function bufferPolicyForDuration(durationMs: number): BufferPolicy {
  const long = Number.isFinite(durationMs) && durationMs >= LONG_VIDEO_MS;
  return {
    preferredForwardBufferDuration: long ? LONG_FORWARD_BUFFER_S : SHORT_FORWARD_BUFFER_S,
    minBufferForPlayback: long ? LONG_MIN_BUFFER_S : SHORT_MIN_BUFFER_S,
    prioritizeTimeOverSizeThreshold: true,
  };
}

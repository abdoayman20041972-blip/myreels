/**
 * Like interaction rules (Phase 5).
 *
 * Double-tap-to-like follows TikTok semantics: a double tap is always an
 * endorsement, never a retraction. Tapping the heart button twice is a
 * deliberate toggle; hammering the video surface is not. Without this rule
 * a user celebrating a clip with several double taps would unlike it again
 * on the second tap and re-like it on the third — visibly flapping the
 * side heart for no reason.
 *
 * Pure function: no player, no store — fully unit-testable.
 */

/**
 * The liked state a video should end up in after a double tap on its
 * surface. Always liked — an already-liked video just replays the heart
 * burst animation.
 */
export function likedAfterDoubleTap(current: 0 | 1): 0 | 1 {
  void current;
  return 1;
}

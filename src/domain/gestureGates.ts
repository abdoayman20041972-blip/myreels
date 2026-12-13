/**
 * v6.10.x (تقرير المرحلة 4، V-05 / V-07) — power-gesture entry gates —
 * PURE logic, no React/Expo imports.
 *
 * The feed-level power gestures (horizontal seek, hold-to-boost) live in
 * PowerGestureLayer, but their START conditions
 * read live state from refs and stores. Hoisting the decisions here keeps
 * them unit-testable (the same pattern as holdRate/seekTargetMs) and the
 * component callbacks thin.
 */

/**
 * V-05 — may the horizontal seek drag begin on this touch?
 *
 * No while a hold-to-boost owns the touch, and no while the active video
 * surface is zoomed: a zoom-PAN is a horizontal drag too, and it must move
 * the frame, not scrub the video.
 */
export function canBeginSeekDrag(holdBegun: boolean, zoomed: boolean): boolean {
  return !holdBegun && !zoomed;
}

/**
 * V-05 — may the hold-to-boost begin on this touch?
 *
 * No while the seek drag owns the touch, and no while zoomed: a pinch
 * STARTS as two resting fingers — long-press would race it.
 */
export function canBeginHoldBoost(seekBegun: boolean, zoomed: boolean): boolean {
  return !seekBegun && !zoomed;
}

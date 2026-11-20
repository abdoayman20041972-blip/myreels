/**
 * v6.10.x (تقرير المرحلة 4، V-05 / V-07) — power-gesture entry gates —
 * PURE logic, no React/Expo imports.
 *
 * The feed-level power gestures (horizontal seek, hold-to-boost, edge
 * brightness/volume) live in PowerGestureLayer, but their START conditions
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
 * No while a drag owns the touch (edge or seek), and no while zoomed: a
 * pinch STARTS as two resting fingers — long-press would race it.
 */
export function canBeginHoldBoost(
  edgeBegun: boolean,
  seekBegun: boolean,
  zoomed: boolean,
): boolean {
  return !edgeBegun && !seekBegun && !zoomed;
}

/**
 * V-07 — is an edge-base system read still the CURRENT one?
 *
 * `readEdgeBase` is async (native brightness/volume bridge). A drag that
 * finalized can leave its read in flight; a NEW drag then starts its own.
 * Only the read whose sequence number still matches the live counter may
 * write the base value — a stale resolution used to overwrite the new
 * drag's baseline mid-gesture.
 */
export function isCurrentEdgeRead(readSeq: number, liveSeq: number): boolean {
  return readSeq === liveSeq;
}

/**
 * How far a panel must move up so it sits just above the keyboard.
 *
 * `extent` = the keyboard's height measured from the SCREEN bottom (event
 * height plus the navigation-bar inset: RN reports the part above the bar).
 * `gapBelow` = distance from the panel wrapper's bottom edge to the screen
 * bottom (0 when it ends at the screen bottom; it GROWS when the window
 * itself shrank for the keyboard, which cancels the lift: no double lift).
 * It does not use the event's screenY: under edge-to-edge that value can
 * still be the screen bottom, which made the lift 0 and left the input
 * hidden behind the keyboard.
 */
export function keyboardLiftFor(extent: number, gapBelow: number, extra: number): number {
  return Math.max(0, extent - Math.max(0, gapBelow)) + extra;
}

/**
 * Where the keyboard's top edge is, in window coordinates. Two independent
 * estimates exist and either can be wrong on a given device/stack: the
 * extent measured up from the screen bottom, and the event's own screenY
 * (which under edge-to-edge is sometimes just the screen bottom). The HIGHER
 * keyboard (smaller y) wins: a gap above the keyboard is cosmetic, a field
 * hidden behind it is a broken screen.
 */
export function keyboardTopFor(screenHeight: number, extent: number, eventScreenY: number): number {
  const estimate = screenHeight - extent;
  return eventScreenY > 0 && eventScreenY < estimate ? eventScreenY : estimate;
}

/**
 * Closed-loop correction: the lift needed so the field that must stay
 * visible (`rowBottom`, measured WHERE IT REALLY IS on screen, i.e. including
 * the lift already applied) ends `margin` above the keyboard. Returns the new
 * TOTAL lift (never negative).
 */
export function keepVisibleLift(
  currentLift: number,
  rowBottom: number,
  keyboardTop: number,
  margin: number,
): number {
  return Math.max(0, currentLift + (rowBottom - (keyboardTop - margin)));
}

/** Largest settle correction (dp). A bigger "gap" is a coordinate mismatch, not a strip of video. */
export const SETTLE_MAX = 120;

/**
 * 8.0.1 settle correction for the keyboard-controller sticky sheet. `current`
 * is the correction already applied (extra lift, dp). `panelBottom` is where
 * the panel really ends on screen, `keyboardTop` where the keyboard starts.
 * A positive gap (video visible between panel and keyboard) raises the lift.
 * The correction NEVER goes below 0: an overlap is left to the base lift, so
 * a wrong coordinate estimate can only leave a small gap, never push the
 * input under the keyboard. Gaps under 1 dp are ignored; clamped to SETTLE_MAX.
 */
export function settleCorrectionFor(
  current: number,
  panelBottom: number,
  keyboardTop: number,
): number {
  const gap = keyboardTop - panelBottom;
  if (!Number.isFinite(gap) || Math.abs(gap) < 1) {
    return current;
  }
  return Math.max(0, Math.min(SETTLE_MAX, current + gap));
}

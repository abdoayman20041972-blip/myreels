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

/** A measured gap above this (dp) is bad data (coordinate mismatch), not a strip of video. */
export const SETTLE_MAX_GAP = 40;
/** Largest total correction (dp). */
export const SETTLE_MAX = 40;

export type SettleState = {
  /** Extra lift (dp) applied now. */
  correction: number;
  /** The correction before the last step (to undo it). */
  prev: number;
  /** The gap measured at the last step, null before the first. */
  lastGap: number | null;
  /** True once a step proved useless: no more changes until the keyboard reopens. */
  frozen: boolean;
};

export const SETTLE_INITIAL: SettleState = { correction: 0, prev: 0, lastGap: null, frozen: false };

/**
 * 8.0.1 settle step for the keyboard-controller sticky sheet. The gap is
 * measured WITH the current correction already applied (panel bottom is where
 * the panel really is now), so adding it to the correction is idempotent for a
 * real strip: the next check sees a gap near 0. A constant measurement bias
 * would show the SAME gap again after a step: that step is undone and the
 * correction freezes, so a bad coordinate system can cost at most one check.
 * Rules: gaps under 1 dp are stable; an overlap (negative gap) or a gap above
 * SETTLE_MAX_GAP is ignored (never lowers, never trusts a wild reading), so
 * the input can never be pushed under the keyboard by this code.
 */
export function settleStepFor(
  state: SettleState,
  panelBottom: number,
  keyboardTop: number,
): SettleState {
  if (state.frozen) {
    return state;
  }
  const gap = keyboardTop - panelBottom;
  if (!Number.isFinite(gap) || gap < 1 || gap > SETTLE_MAX_GAP) {
    return state;
  }
  const stepApplied = state.correction > state.prev;
  if (stepApplied && state.lastGap != null && gap >= state.lastGap - 1) {
    return { correction: state.prev, prev: state.prev, lastGap: gap, frozen: true };
  }
  return {
    correction: Math.min(SETTLE_MAX, state.correction + gap),
    prev: state.correction,
    lastGap: gap,
    frozen: false,
  };
}

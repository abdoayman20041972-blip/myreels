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

/** Largest gap (share of the screen height) trusted as a real docked slot (tab bar etc.). */
export const SHEET_GAP_MAX_RATIO = 0.25;

/**
 * 8.0.2: distance (dp) from the bottom of a sheet's container to the bottom
 * of the reference height, from a window measurement. Returns null for a
 * REJECTED reading (NaN, zero height, overlap, or a gap above a quarter of
 * the reference: bad data) so a caller can hold its last good value, and 0
 * for a real "the container reaches the bottom" (gap under 1 dp).
 */
export function sheetGapReading(refHeight: number, y: number, height: number): number | null {
  if (![refHeight, y, height].every(Number.isFinite) || refHeight <= 0 || height <= 0) {
    return null;
  }
  const gap = refHeight - (y + height);
  if (gap < -1 || gap > refHeight * SHEET_GAP_MAX_RATIO) {
    return null;
  }
  return gap < 1 ? 0 : Math.round(gap);
}

/** Like sheetGapReading, but a rejected reading is 0 (never cancels the lift). */
export function sheetGapFor(screenHeight: number, y: number, height: number): number {
  return sheetGapReading(screenHeight, y, height) ?? 0;
}

/**
 * Which height measureInWindow coordinates are relative to. Normally the
 * SCREEN height (edge-to-edge: the window spans the screen). In split-screen
 * or freeform the window is clearly smaller than the screen (more than the
 * navigation-bar inset plus 4 dp), and coordinates are relative to THAT
 * window, so its own height is the reference.
 */
export function sheetReferenceHeight(screenHeight: number, windowHeight: number, navBar: number): number {
  if (Number.isFinite(windowHeight) && windowHeight > 0 && screenHeight - windowHeight > navBar + 4) {
    return windowHeight;
  }
  return screenHeight;
}

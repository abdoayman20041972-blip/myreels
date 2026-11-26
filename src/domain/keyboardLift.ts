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

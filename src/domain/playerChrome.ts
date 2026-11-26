/**
 * Pure rules for the player chrome (design phase 2): the speed button cycle
 * and the docked nav bar's metrics. No React, no I/O.
 */

/** The speed button's loop: 1x → 1.25x → 1.5x → 2x → 1x. */
const SPEED_CYCLE = [1, 1.25, 1.5, 2] as const;

/** The next speed in the loop. Any rate outside the loop (0.5x, 0.75x)
 *  steps to the next faster loop entry, or back to 1x past the end. */
export function nextSpeed(current: number): number {
  for (const rate of SPEED_CYCLE) {
    if (rate > current + 0.001) {
      return rate;
    }
  }
  return SPEED_CYCLE[0];
}

/** Label shown on the speed button, e.g. "1.25x". */
export function speedLabel(rate: number): string {
  return `${Number.isInteger(rate) ? rate : rate}x`;
}

/** Docked nav bar metrics (dp). The bar is FIXED (no auto-hide) and a bit
 *  taller than the old 56: 52dp tabs + the row's 6+6 vertical padding = 64.
 *  Keep in sync with the tab's minHeight in (tabs)/_layout.tsx. */
const NAV_BAR_HEIGHT = 64;
/** Clear space kept between the progress bar and the bar's top edge: small,
 *  so the bar fills the black band under it instead of floating below it. */
const NAV_PROGRESS_GAP = 2;

/** How far the player's bottom content (progress bar, caption, tools) must
 *  rise so it ends above the docked bar: inset + bar + clearance. The bar
 *  itself sits flush at the bottom edge (its own paddingBottom covers the
 *  system inset), so no gap is added below it. */
export function playerBottomLift(bottomInset: number): number {
  return bottomInset + NAV_BAR_HEIGHT + NAV_PROGRESS_GAP;
}

/** Rail bottom offset that puts the centre of the rail's last item on the
 *  centre line of the folder chip (chip bottom = base + blockH - chipH). */
export function railBottomAlignedToChip(
  base: number,
  blockH: number,
  chipH: number,
  itemH: number,
): number {
  return base + blockH - chipH / 2 - itemH / 2;
}

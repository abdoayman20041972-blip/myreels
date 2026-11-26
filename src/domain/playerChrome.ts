/**
 * Pure rules for the player chrome (design phase 2): the speed button cycle
 * and the floating nav capsule's auto-hide. No React, no I/O.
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

/** The nav capsule hides this long after playback starts in the player. */
export const NAV_AUTO_HIDE_MS = 3000;

/** True when the capsule must be visible: always off the player tab, and in
 *  the player until it was hidden by the timer (touch resets it). */
export function isNavVisible(onPlayerTab: boolean, hiddenByTimer: boolean): boolean {
  return !onPlayerTab || !hiddenByTimer;
}

/** Floating nav capsule metrics (dp). Height is the original 56 (the user
 *  asked for ~20% more LENGTH only); it sits NAV_BOTTOM_GAP above the system
 *  inset, a little lower than before. */
const NAV_CAPSULE_HEIGHT = 56;
export const NAV_BOTTOM_GAP = 6;
/** Clear space kept between the progress bar and the capsule's top edge. */
const NAV_PROGRESS_GAP = 10;

/** How far the player's bottom content (progress bar, caption, tools) must
 *  rise so it ends above the capsule: inset + gap + capsule + clearance. */
export function playerBottomLift(bottomInset: number): number {
  return bottomInset + NAV_BOTTOM_GAP + NAV_CAPSULE_HEIGHT + NAV_PROGRESS_GAP;
}

/** Touch lock: how long the unlock button must be held (ms). */
export const TOUCH_UNLOCK_HOLD_MS = 2000;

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

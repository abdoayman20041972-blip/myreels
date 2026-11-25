/**
 * Pure rules for the player chrome (design phase 2): the speed button cycle
 * and the floating nav capsule's auto-hide. No React, no I/O.
 */

/** The speed button's loop: 1x → 1.25x → 1.5x → 2x → 1x. */
export const SPEED_CYCLE = [1, 1.25, 1.5, 2] as const;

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

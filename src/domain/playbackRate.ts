/**
 * Effective playback rate (Phase 2 settings).
 *
 * Speed is stored PER VIDEO, but a global default exists too. A video follows
 * the global default until the user picks a speed for it explicitly
 * (SpeedSheet -> setPlaybackRate sets playback_rate_custom = 1); after that it
 * always uses its own stored rate, even if the global default changes later.
 */

/** Choices offered for the global default speed. */
export const DEFAULT_SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;

export type DefaultSpeed = (typeof DEFAULT_SPEED_OPTIONS)[number];

/** True when `rate` is one of the selectable default speeds. */
export function isDefaultSpeedOption(rate: number): rate is DefaultSpeed {
  return (DEFAULT_SPEED_OPTIONS as readonly number[]).includes(rate);
}

/**
 * The rate a video actually plays at:
 * - customized video  -> its own stored rate
 * - everything else   -> the global default speed
 */
export function effectivePlaybackRate(
  playbackRate: number,
  custom: 0 | 1,
  defaultRate: number,
): number {
  return custom === 1 ? playbackRate : defaultRate;
}

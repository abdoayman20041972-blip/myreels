/**
 * v6.0 — auto-scroll (auto-advance) policy — PURE logic.
 *
 * When the setting is ON, a video that reaches its end advances the feed to
 * the next item instead of looping. End detection rides the player's
 * timeUpdate stream (0.5s interval): the tolerance must be at least one
 * interval so the LAST tick before the end still counts.
 */

/** The last timeUpdate before the end can land up to one interval early
 * (0.5s) — anything within this window of the duration counts as "ended". */
export const AUTO_ADVANCE_TOLERANCE_S = 0.55;

export function shouldAutoAdvance(
  enabled: boolean,
  isActive: boolean,
  alreadyFired: boolean,
  currentTimeS: number,
  durationS: number,
  /** 8.0.0 — a sheet or dialog is open: never move the feed under it. */
  blocked = false,
): boolean {
  if (!enabled || !isActive || alreadyFired || blocked) {
    return false;
  }
  if (!(durationS > 0) || !(currentTimeS > 0)) {
    return false;
  }
  return currentTimeS >= durationS - AUTO_ADVANCE_TOLERANCE_S;
}

/** A backwards seek (or a fresh activation) re-arms the latch so a replay
 * can auto-advance again at its own end. */
export function shouldResetAdvanceLatch(
  currentTimeS: number,
  durationS: number,
): boolean {
  if (!(durationS > 0)) {
    return true; // unknown duration — treat as a fresh video
  }
  return currentTimeS < durationS - 1;
}

/** A video that already played to its end is parked at (or within one tick
 * of) its duration. Re-activating it (the user scrolled back UP) must not
 * count that parked position as a fresh "ended" tick: the feed would push
 * him straight down again, every time. True = rewind it before playing. */
export function isParkedAtEnd(currentTimeS: number, durationS: number): boolean {
  return (
    Number.isFinite(durationS) &&
    durationS > 0 &&
    currentTimeS >= durationS - AUTO_ADVANCE_TOLERANCE_S
  );
}

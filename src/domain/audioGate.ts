/**
 * v7.0.0 — the audio gate (pure decision logic).
 *
 * Why it exists: two field reports — «الصوت يشتغل وأنا في تبويب آخر» and
 * «الصوت يكمل بعد ما أطلع من التطبيق». Every start/stop path in the feed was
 * individually guarded, but nothing enforced the rule at the ONE point all of
 * them share: the moment a player actually STARTS playing. Any late `play()`,
 * a source swap, a retry, a recycled cell or a race between two listeners
 * could slip through. The gate is checked from the player's own
 * `playingChange` event, so a stray start is cut off immediately whatever
 * triggered it.
 */

export type AudioGateInput = {
  /** This cell is the feed's current item (neighbors never make sound). */
  isActiveItem: boolean;
  /** This screen is the focused one (no other tab / pushed route on top). */
  screenFocused: boolean;
  /** The app-lock overlay is up. */
  locked: boolean;
  /** A bottom sheet (comments / speed / more) is open over the feed. */
  sheetOpen: boolean;
};

/** True when a player is allowed to be audible right now. */
export function mayPlayAudio(input: AudioGateInput): boolean {
  return (
    input.isActiveItem && input.screenFocused && !input.locked && !input.sheetOpen
  );
}

/** How often the background sweep re-checks while the app is hidden. */
export const BACKGROUND_SWEEP_INTERVAL_MS = 1500;

/**
 * A PiP flag still set this long after the app became ACTIVE again is stale:
 * the real window cannot coexist with the foreground app, and the stop
 * callback evidently never arrived. A stale flag made every later background
 * stint "keep hands off" the player — endless audio over the home screen.
 */
export const STALE_PIP_AFTER_ACTIVE_MS = 1500;

/**
 * The background sweep's verdict: pause everything when the app is not on
 * screen and no REAL PiP window is up. (A confirmed PiP window owns playback
 * on purpose — its sound is the feature.)
 */
export function shouldSweepSilent(appState: string, pipActive: boolean): boolean {
  return appState !== 'active' && !pipActive;
}

/** True when the PiP flag outlived the PiP window (see STALE_PIP_AFTER_ACTIVE_MS). */
export function isPipFlagStale(appState: string, pipActive: boolean): boolean {
  return appState === 'active' && pipActive;
}

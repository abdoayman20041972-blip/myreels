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
 * v7.0.4 — how long an UNCONFIRMED PiP flag may keep the audio alive while
 * no window came. The manual pre-Android-12 entry arms the flag
 * OPTIMISTICALLY right before its async native call; when the window never
 * materializes (OEM quirks — exactly the phones where «PiP doesn't work»,
 * and the promise never rejects), nothing but this expiry stops the sound:
 * the native pause was skipped because `autoEnter` was armed, and every JS
 * net trusted the flag. Two seconds is several times the real
 * window-appearance latency, so a legitimate entry confirms well inside it
 * (the native start event flips `pipConfirmed` and the clock stops mattering).
 */
export const PIP_UNCONFIRMED_EXPIRY_MS = 2000;

/**
 * v7.0.4 — the verifiable truth about the PiP window, read from the ui store
 * at decision time. `pipConfirmed` is set ONLY by the real native
 * `onPictureInPictureStart` event; an optimistic arm is unconfirmed and
 * expires (see isPipLive).
 */
export type PipSnapshot = {
  /** The flag is up (optimistic arm or confirmed window). */
  pipActive: boolean;
  /** The native onPictureInPictureStart event actually arrived. */
  pipConfirmed: boolean;
  /** Date.now() when the flag was last armed (unconfirmed arms only). */
  pipSetAt: number;
};

/**
 * v7.0.4 — is a PiP window REALLY up? The flag counts only when the native
 * start event confirmed it, or while an unconfirmed arm is still young (the
 * entry is in flight and must not be raced by the watchdog). An unconfirmed
 * arm older than PIP_UNCONFIRMED_EXPIRY_MS is a phantom: no window exists,
 * and every hands-off decision based on it is an audio leak.
 */
export function isPipLive(now: number, snap: PipSnapshot): boolean {
  if (!snap.pipActive) {
    return false;
  }
  return snap.pipConfirmed || now - snap.pipSetAt <= PIP_UNCONFIRMED_EXPIRY_MS;
}

/**
 * A PiP flag still set this long after the app became ACTIVE again is stale:
 * the real window cannot coexist with the foreground app, and the stop
 * callback evidently never arrived. A stale flag made every later background
 * stint "keep hands off" the player — endless audio over the home screen.
 */
export const STALE_PIP_AFTER_ACTIVE_MS = 1500;

/**
 * The background sweep's verdict: pause everything when the app is not on
 * screen and no LIVE PiP window is up (v7.0.4: pass isPipLive(...), not the
 * raw flag — an expired optimistic arm is a phantom, not a window). (A
 * confirmed PiP window owns playback on purpose — its sound is the feature.)
 */
export function shouldSweepSilent(appState: string, pipLive: boolean): boolean {
  return appState !== 'active' && !pipLive;
}

/** True when the PiP flag outlived the PiP window (see STALE_PIP_AFTER_ACTIVE_MS). */
export function isPipFlagStale(appState: string, pipActive: boolean): boolean {
  return appState === 'active' && pipActive;
}

/**
 * v6.2 — picture-in-picture on pre-Android-12 devices (pure decision logic).
 *
 * expo-video's `startsPictureInPictureAutomatically` maps to Android's
 * `setAutoEnterEnabled`, which ONLY exists on Android 12 (SDK 31)+. The
 * system PiP mode itself has been available since Android 8 (SDK 26) — so on
 * Android 8–11 (the user's Android 11 phone, «ميزة pip لا تعمل») nothing
 * ever fired the transition: the video just died with the app.
 *
 * The fix: when the app backgrounds while THIS item is the active, playing
 * one, the app calls the player's `startPictureInPicture()` itself — the
 * classic pre-S pattern (the native equivalent of onUserLeaveHint →
 * enterPictureInPictureMode). On 12+ the native auto-enter owns the
 * transition and the manual call is skipped (it would double-fire).
 *
 * v6.10 — PiP LIFECYCLE policy (still pure, still unit-tested). The
 * long-standing bug (since v6.1, reported against v6.9): after the user
 * dismissed the PiP window with X, the audio kept playing over the home
 * screen. Root causes, all fixed by the two decision functions below
 * (wired in FeedScreen):
 * 1. Nothing listened to onPictureInPictureStart/Stop, so the app had no
 *    idea a PiP window was up — and backgrounding paused only the ACTIVE
 *    player while the PiP candidate had to be left alone.
 * 2. Dismissing the window with X delivers onPictureInPictureStop while the
 *    app is hidden, and NO further AppState event follows — the stop
 *    callback is the ONLY hook where the players can be silenced.
 * 3. EXPANDING the window back to fullscreen also fires onPictureInPicture
 *    Stop (usually right before the matching AppState 'active' event) —
 *    playback must CONTINUE in that case, not stop.
 */

/** Android S (12) = SDK 31 — where setAutoEnterEnabled appears. */
export const PIP_NATIVE_AUTO_SDK = 31;

/**
 * v6.10 — separates EXPAND from X-CLOSE when the PiP stop event lands while
 * AppState.currentState still reads 'background' (the usual native order on
 * expand: onPictureInPictureModeChanged(false) → onResume, so the JS stop
 * callback runs a few dozen ms BEFORE the 'active' event). If the app turns
 * active again within this window, the PiP stint was an expand and playback
 * continues; a human re-launch after an X-close cannot land inside it (the
 * launcher animation alone is slower).
 */
export const PIP_EXPAND_GRACE_MS = 1000;

/**
 * v6.10 — how long the feed waits for onPictureInPictureStart to confirm a
 * PREDICTED PiP entry. On backgrounding, the 'background' AppState event can
 * beat the PiP-start event to JS (manual path: the app itself has not called
 * startPictureInPicture yet; native path: OEM ordering). The feed must not
 * pause the player that is about to float — but if no PiP window ever
 * materializes (screen-off instead of a home swipe, a refused entry), the
 * players are silenced after this window.
 */
export const PIP_CONFIRM_TIMEOUT_MS = 1000;

/** True when the app must MANUALLY enter PiP on backgrounding (Android 8–11). */
export function needsManualPipEnter(platformVersion: number): boolean {
  return platformVersion < PIP_NATIVE_AUTO_SDK;
}

/**
 * v6.10 — true when the ACTIVE item is about to enter PiP on backgrounding,
 * on ANY Android version: the manual path (8–11) calls startPictureInPicture
 * itself, the native auto-enter (12+) owns the transition. FeedScreen uses
 * this as the "PiP is imminent" prediction so it keeps its hands off the
 * player even when the onPictureInPictureStart event has not reached JS yet.
 */
export function isPipCandidateOnBackground(
  isActive: boolean,
  pipEnabled: boolean,
  playing: boolean,
  pipSupported: boolean,
): boolean {
  return pipSupported && pipEnabled && isActive && playing;
}

/**
 * Decide whether THIS video item should enter PiP now that the app is going
 * to the background.
 *
 * @param platformVersion  Platform.Version on Android (the SDK int)
 * @param isActive         this item is the feed's current item
 * @param pipEnabled       the user's PiP setting
 * @param playing          the player is actually playing (a paused video has
 *                         no business floating over the home screen)
 * @param pipSupported     expo-video's isPictureInPictureSupported()
 */
export function shouldEnterPipOnBackground(
  platformVersion: number,
  isActive: boolean,
  pipEnabled: boolean,
  playing: boolean,
  pipSupported: boolean,
): boolean {
  return (
    isPipCandidateOnBackground(isActive, pipEnabled, playing, pipSupported) &&
    needsManualPipEnter(platformVersion)
  );
}

/** What the feed should do with its registered players on an AppState change. */
export type AppStatePlayerAction =
  /**
   * Leaving the app WITHOUT PiP: pause EVERY registered player (a neighbor
   * left playing by some race must not keep the audio alive) and remember
   * `wasPlaying` for the resume decision.
   */
  | 'stop-all-players'
  /**
   * The PiP window is up (or the active item is about to enter one): hands
   * off — the window owns playback. Also used for the expand race: the app
   * just turned active but the PiP-stop event is still in flight.
   */
  | 'keep-pip-playing'
  /**
   * Back in the foreground with no PiP window: let the resume policy decide
   * (shouldResumePlayback: was playing + screen focused + not locked).
   */
  | 'apply-resume-policy';

/** v6.10 — pure stop/resume decision for the feed's AppState listener. */
export function decideOnAppStateChange(input: {
  state: string;
  pipActive: boolean;
  playing: boolean;
}): { action: AppStatePlayerAction; wasPlaying: boolean } {
  if (input.state !== 'active') {
    return input.pipActive
      ? { action: 'keep-pip-playing', wasPlaying: input.playing }
      : { action: 'stop-all-players', wasPlaying: input.playing };
  }
  // Active again. If the PiP window is still flagged up, the stop event is
  // still in flight (expand race) — hands off until it lands; its handler
  // keeps the playback going.
  if (input.pipActive) {
    return { action: 'keep-pip-playing', wasPlaying: input.playing };
  }
  return { action: 'apply-resume-policy', wasPlaying: input.playing };
}

/**
 * v6.10 — what to do the moment onPictureInPictureStop fires.
 * 'active'  → the user EXPANDED the window back to fullscreen (the stop
 *             event landed after the app was already active): keep playing.
 * otherwise → the window was DISMISSED (X) while the app is hidden: silence
 *             everything and forbid resume-on-return. No AppState event
 *             follows a PiP dismissal, so this callback is the only hook.
 *
 * Accepts null/undefined (AppState.currentState's type): anything that is
 * not exactly 'active' counts as hidden — fail silent, never keep playing.
 */
export function decideOnPipStop(
  appState: string | null | undefined,
): 'stop-all-players' | 'keep-playing' {
  return appState === 'active' ? 'keep-playing' : 'stop-all-players';
}

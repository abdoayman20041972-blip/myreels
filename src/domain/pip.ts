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
 */

/** Android S (12) = SDK 31 — where setAutoEnterEnabled appears. */
export const PIP_NATIVE_AUTO_SDK = 31;

/** True when the app must MANUALLY enter PiP on backgrounding (Android 8–11). */
export function needsManualPipEnter(platformVersion: number): boolean {
  return platformVersion < PIP_NATIVE_AUTO_SDK;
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
    pipSupported &&
    pipEnabled &&
    isActive &&
    playing &&
    needsManualPipEnter(platformVersion)
  );
}

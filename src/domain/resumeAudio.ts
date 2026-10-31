/**
 * v2.3.2 — pure rules for audio/playback when the app returns from the
 * background. Kept free of React/network so they are unit-testable.
 */

/**
 * A background stint shorter than this is treated as "not really leaving":
 * system sheets (biometric prompt, native share, permission dialogs) flip
 * AppState to background and back within a moment — muting there would
 * surprise the user mid-action. Real app switches take longer.
 */
export const RESUME_MUTE_MIN_BACKGROUND_MS = 1500;

/**
 * True when the app was away long enough to count as a real leave, so the
 * session must come back MUTED (like a fresh launch) until the user touches
 * the volume keys.
 */
export function shouldMuteOnResume(
  backgroundedAt: number | null,
  now: number,
  minBackgroundMs: number = RESUME_MUTE_MIN_BACKGROUND_MS,
): boolean {
  return backgroundedAt != null && now - backgroundedAt >= minBackgroundMs;
}

/**
 * True when a feed player may RESUME playing after the app returns to the
 * foreground: only on the focused screen (never behind the Settings/Folders
 * tab), only if it was actually playing before the background stint, and
 * never while the app-lock overlay is up.
 */
export function shouldResumePlayback(
  wasPlayingBeforeBackground: boolean,
  screenFocused: boolean,
  locked: boolean,
): boolean {
  return wasPlayingBeforeBackground && screenFocused && !locked;
}

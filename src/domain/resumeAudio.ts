/**
 * v3.1 — pure rules for audio/playback when the app returns from the
 * background. Kept free of React/network so they are unit-testable.
 *
 * The v2.3.2 "re-mute on every real return from the background" rule is GONE
 * (user request): the mute state is a SESSION value now — it flips once at
 * process start (muted) and only a full app kill resets it. Backgrounding,
 * tab switches and system dialogs never touch it.
 */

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

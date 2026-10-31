/**
 * App-lock resume policy (v2.1) — PURE logic.
 */

/**
 * Whether the app must re-lock when it becomes active again.
 * - backgroundedAt == null (first launch / never backgrounded): no lock.
 * - timeoutSec <= 0: lock immediately on any resume.
 * - otherwise: lock when at least timeoutSec seconds have passed.
 */
export function shouldLockOnResume(
  backgroundedAt: number | null,
  now: number,
  timeoutSec: number,
): boolean {
  if (backgroundedAt == null) {
    return false;
  }
  if (timeoutSec <= 0) {
    return true;
  }
  return now - backgroundedAt >= timeoutSec * 1000;
}

/**
 * v3.0 — is lock re-engagement currently suppressed?
 *
 * Two independent suppressors:
 * - a system dialog (delete/export confirm) is on screen right now, or
 * - the grace window armed when one just closed is still running.
 *
 * This is what keeps the fingerprint to app ENTRY and hidden-folder ENTRY
 * only: the brief "backgrounded" blip a system dialog causes must never
 * count as leaving the app.
 */
export function isLockSuppressed(
  systemDialogActive: boolean,
  lockSuppressedUntil: number,
  now: number,
): boolean {
  if (systemDialogActive) {
    return true;
  }
  return lockSuppressedUntil > 0 && now < lockSuppressedUntil;
}

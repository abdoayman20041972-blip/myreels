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

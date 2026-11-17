/**
 * v6.4 — the PIN/password verify WATCHDOG (PURE helper).
 *
 * The chunked PBKDF2 always resolves, but on a pathologically weak device
 * the grind can outlast any reasonable patience — and an eternal
 * «جارٍ التحقق…» is exactly what the user reported. Every verify flow now
 * races a hard deadline: past it the UI recovers (error + retry) instead of
 * spinning forever. The KDF itself keeps running in the background and its
 * result is simply ignored — a retry is safe (verifies are read-only).
 */

/** Generous ceiling: 20k rounds ≈ <1s even on weak hardware; 12s means
 * something is genuinely wrong (thermal throttle, debugger, doze). */
export const VERIFY_TIMEOUT_MS = 12_000;

export class VerifyTimeoutError extends Error {
  constructor(elapsedMs: number) {
    super(`verify did not finish within ${elapsedMs}ms`);
    this.name = 'VerifyTimeoutError';
  }
}

/** Race `promise` against the deadline; rejects with VerifyTimeoutError. */
export function withVerifyTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = VERIFY_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new VerifyTimeoutError(timeoutMs));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

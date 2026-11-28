/**
 * 8.0.0 — how many PBKDF2 rounds a password row should use on THIS phone. PURE.
 *
 * A fixed 600k is out: pure-JS PBKDF2 under Hermes is 10-20x slower than a
 * desktop, and 100k rounds already gave users an endless "verifying" spinner
 * (and the 12 s verify watchdog counts as a failed attempt). So the count is
 * chosen from a measured speed so one verify stays within a time budget:
 *   - never below the long-standing 20k (the floor every old row already has),
 *   - never above 600k (the OWASP figure),
 *   - rounded to a multiple of 5k, so tiny timing noise does not change it.
 * The count is stored in each row, so rows of any count keep verifying.
 */
export const KDF_MIN_ITERATIONS = 20_000;
export const KDF_MAX_ITERATIONS = 600_000;
/** What one verify may cost on this phone, in milliseconds. */
export const KDF_BUDGET_MS = 800;
const STEP = 5_000;

/** `msPerThousand` = measured milliseconds for 1000 rounds. */
export function chooseIterations(msPerThousand: number): number {
  if (!Number.isFinite(msPerThousand) || msPerThousand <= 0) {
    return KDF_MIN_ITERATIONS; // cannot measure: stay at the floor
  }
  const raw = (KDF_BUDGET_MS / msPerThousand) * 1000;
  const stepped = Math.floor(raw / STEP) * STEP;
  return Math.min(KDF_MAX_ITERATIONS, Math.max(KDF_MIN_ITERATIONS, stepped));
}

/**
 * Should a stored row be re-hashed at `desired`? Hysteresis on both sides, so
 * a row never flip-flops between runs: only a clearly lower count is raised
 * (< 80% of desired) and only a clearly heavier one is lowered (> 150%).
 */
export function needsRehash(stored: number, desired: number): boolean {
  if (!Number.isFinite(stored) || stored <= 0) {
    return false;
  }
  return stored < desired * 0.8 || stored > desired * 1.5;
}

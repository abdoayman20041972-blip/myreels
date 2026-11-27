import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { chooseIterations, KDF_MIN_ITERATIONS } from '../domain/kdfPolicy';

/**
 * 8.0.0 — measures this phone's PBKDF2 speed once per app session and turns it
 * into the round count for new / re-hashed password rows (domain/kdfPolicy).
 * Any failure keeps the floor (20k), never anything heavier.
 */
const PROBE_ROUNDS = 3_000;
/** The FASTEST of several runs: a busy moment only slows runs down, so the
 *  minimum is the closest to the phone's real speed. */
const PROBE_RUNS = 5;

let cached: Promise<number> | null = null;

async function measure(): Promise<number> {
  let best = Infinity;
  for (let i = 0; i < PROBE_RUNS; i += 1) {
    const t0 = Date.now();
    await pbkdf2Async(sha256, 'myreels-kdf-probe', `probe-${i}`, {
      c: PROBE_ROUNDS,
      dkLen: 32,
      asyncTick: 20,
    });
    best = Math.min(best, Date.now() - t0);
  }
  // Date.now() has ms resolution: a 0 ms run means "too fast to tell", count it as 1 ms.
  return chooseIterations(Math.max(best, 1) / (PROBE_ROUNDS / 1000));
}

/** Rounds a password row should use on this phone (cached for the session). */
export function desiredIterations(): Promise<number> {
  cached ??= measure().catch(() => KDF_MIN_ITERATIONS);
  return cached;
}

export function resetKdfCostForTests(): void {
  cached = null;
}

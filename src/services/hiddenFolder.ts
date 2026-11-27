import * as Crypto from 'expo-crypto';
import { pbkdf2, pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

/**
 * v4.2 — SUPER SECURITY upgrade: the hidden-folder password hash moved from
 * a single salted SHA-256 to PBKDF2-SHA256 (100k iterations, 32-byte key).
 *
 * v6.4 — ITERATIONS REBALANCED 100k → 20k. The user report said it plainly:
 * «كلمة المرور تقول جار التحقق ولا ينتهي التحقق» — on a weak phone the
 * pure-JS 100k-round grind under Hermes takes SECONDS per verify (the JS
 * math is ~135ms on a desktop JIT; Hermes has no JIT and a low-end ARM
 * core is 10-20× slower), so every unlock looked like an eternal spinner.
 * These hashes are UI-GATE secrets only — the vault's ENCRYPTION key is an
 * independent random master key held in the Android Keystore, never derived
 * from this password — and both gates already rate-limit online guessing
 * (5 wrong tries → 30s cooldown). 20k rounds keep an offline DB-dump
 * brute-force expensive while a verify stays under a second on weak
 * hardware. The format stores the count per-row, so existing 100k rows keep
 * verifying at their own count and are transparently RE-HASHED at 20k on
 * the next successful verify (see the `downgrade` field below).
 *
 * Format: `v2$<iterations>$<saltHex>$<hashHex>`. Old rows (plain hex from the
 * v2.1 single SHA-256) still verify through the legacy path, and every
 * successful legacy verify is transparently UPGRADED to v2 by the caller
 * (settingsStore.verifyHiddenPassword) — no user action needed.
 *
 * v6.2 — the CHUNKED variants (hashPasswordAsync / verifyPasswordAsync): the
 * one-shot pbkdf2() blocks the JS thread for the WHOLE grind — on a
 * mid/low-end phone that is a multi-second total freeze (dead keypad, frozen
 * animation), which is exactly why the app-lock PIN felt broken («لا يعمل»).
 * The chunked loop yields to the event loop every few rounds so animations,
 * haptics and touches keep flowing while the KDF grinds. Same math, same
 * output (unit-tested for equality against the one-shot).
 */

/** PBKDF2 iteration count for NEW hashes (see the v6.4 note above). */
export const PBKDF2_ITERATIONS = 20_000;

/** H-13 (تقرير المرحلة 6) — minimum length for NEW hidden-folder
 *  passwords (was 4 since v2.1). A 4-char/4-digit PBKDF2-20k hash is
 *  brute-forceable offline in under a second, so set/change flows now
 *  demand 6+; EXISTING shorter passwords keep verifying (the verify path
 *  has no length gate) — nobody gets locked out by the upgrade. */
export const HIDDEN_PW_MIN_LENGTH = 6;

/** How often (ms) the async KDF hands the thread back to the UI.
 * v6.4 — 10→20: RN's setTimeout(0) roundtrip costs 4-16ms on weak devices,
 * so yielding twice as often nearly doubled the wall time for zero visual
 * gain; 20ms keeps the UI at 60fps-adjacent responsiveness with half the
 * scheduling overhead. */
const KDF_ASYNC_TICK_MS = 20;

/** Random 16-byte hex salt for the hidden-folder password. */
export async function newSalt(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(16);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** H-18 (تقرير المرحلة 6) — CONSTANT-TIME string equality for the fixed-
 *  charset secret comparisons (hex digests / full v2 rows). A `===` bails
 *  at the first differing character, leaking a matching-prefix oracle into
 *  timing; the XOR accumulator reads every character regardless. Length
 *  mismatches return fast — these formats have PUBLIC, fixed lengths. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** PBKDF2-SHA256, v2 format. Synchronous (pure JS, ~100-300ms on device). */
export function hashPasswordV2(pw: string, salt: string, iterations = PBKDF2_ITERATIONS): string {
  const digest = pbkdf2(sha256, pw, salt, { c: iterations, dkLen: 32 });
  return `v2$${iterations}$${salt}$${toHex(digest)}`;
}

/**
 * v6.2 — PBKDF2-SHA256 via @noble's ASYNC engine: same output as the
 * one-shot (literally the same code path — the unit tests assert equality)
 * but it hands the JS thread back to the UI every KDF_ASYNC_TICK_MS, so the
 * keypad, animations and haptics keep flowing while the KDF grinds.
 *
 * v6.5 — exported: services/appPin.ts reuses this engine for the ONE-OFF
 * legacy-row migration verify (a PIN row stored before v6.5 still carries
 * its old PBKDF2 work factor and must be ground once before it upgrades to
 * the instant pin1$ scheme).
 */
export function runKdf(
  pw: string,
  salt: string,
  iterations: number,
): Promise<Uint8Array> {
  return pbkdf2Async(sha256, pw, salt, {
    c: iterations,
    dkLen: 32,
    asyncTick: KDF_ASYNC_TICK_MS,
  });
}

/** The v2.1 legacy single SHA-256 of "<salt>:<pw>" (kept ONLY to verify old rows). */
export async function hashPasswordLegacy(pw: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pw}`);
}

/**
 * Hashes with the CURRENT scheme (v2) — used by set/change flows.
 * The salt is generated when not supplied.
 */
export async function hashPassword(
  pw: string,
  salt?: string,
): Promise<{ salt: string; hash: string }> {
  const s = salt ?? (await newSalt());
  return { salt: s, hash: hashPasswordV2(pw, s) };
}

/** v6.2 — the FREEZE-FREE hashPassword (async-tick KDF under the hood). */
export async function hashPasswordAsync(
  pw: string,
  salt?: string,
): Promise<{ salt: string; hash: string }> {
  const s = salt ?? (await newSalt());
  const digest = await runKdf(pw, s, PBKDF2_ITERATIONS);
  return { salt: s, hash: `v2$${PBKDF2_ITERATIONS}$${s}$${toHex(digest)}` };
}

/**
 * Verifies against either format. Returns `true` + `upgrade` (the ready v2
 * hash using the SAME salt) when the row was legacy — the caller persists it.
 */
export async function verifyPassword(
  pw: string,
  salt: string,
  hash: string,
): Promise<{ ok: boolean; upgrade?: { salt: string; hash: string } }> {
  if (hash.startsWith('v2$')) {
    const parts = hash.split('$');
    if (parts.length !== 4) {
      return { ok: false };
    }
    const iterations = Number(parts[1]);
    if (!Number.isFinite(iterations) || iterations <= 0) {
      return { ok: false };
    }
    // H-18 — constant-time compare (see constantTimeEqual).
    return { ok: constantTimeEqual(hashPasswordV2(pw, parts[2], iterations), hash) };
  }
  const legacyOk = constantTimeEqual(await hashPasswordLegacy(pw, salt), hash);
  if (!legacyOk) {
    return { ok: false };
  }
  return { ok: true, upgrade: { salt, hash: hashPasswordV2(pw, salt) } };
}

/**
 * v6.4 — what verifyPasswordAsync hands back. `upgrade` migrates a legacy
 * (single SHA-256) row to PBKDF2; `downgrade` re-hashes a v2 row that was
 * ground with MORE iterations than today's PBKDF2_ITERATIONS (e.g. the old
 * 100k) at the current count — the caller persists it so the NEXT verify is
 * proportionally faster. Same salt, same password, just today's work factor.
 */
type VerifyPasswordResult = {
  ok: boolean;
  upgrade?: { salt: string; hash: string };
  downgrade?: { salt: string; hash: string };
};

/** v6.2 — the FREEZE-FREE verifyPassword (chunked KDF under the hood). */
export async function verifyPasswordAsync(
  pw: string,
  salt: string,
  hash: string,
): Promise<VerifyPasswordResult> {
  if (hash.startsWith('v2$')) {
    const parts = hash.split('$');
    if (parts.length !== 4) {
      return { ok: false };
    }
    const iterations = Number(parts[1]);
    if (!Number.isFinite(iterations) || iterations <= 0) {
      return { ok: false };
    }
    const digest = await runKdf(pw, parts[2], iterations);
    // H-18 — constant-time compare (see constantTimeEqual).
    if (!constantTimeEqual(`v2$${iterations}$${parts[2]}$${toHex(digest)}`, hash)) {
      return { ok: false };
    }
    // v6.4 — a heavier-than-today row that just verified: hand the caller a
    // 20k re-hash to persist (same salt), so the next unlock is fast.
    if (iterations > PBKDF2_ITERATIONS) {
      const slim = await runKdf(pw, parts[2], PBKDF2_ITERATIONS);
      return {
        ok: true,
        downgrade: {
          salt: parts[2],
          hash: `v2$${PBKDF2_ITERATIONS}$${parts[2]}$${toHex(slim)}`,
        },
      };
    }
    return { ok: true };
  }
  const legacyOk = constantTimeEqual(await hashPasswordLegacy(pw, salt), hash);
  if (!legacyOk) {
    return { ok: false };
  }
  const digest = await runKdf(pw, salt, PBKDF2_ITERATIONS);
  return { ok: true, upgrade: { salt, hash: `v2$${PBKDF2_ITERATIONS}$${salt}$${toHex(digest)}` } };
}

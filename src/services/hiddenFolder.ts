import * as Crypto from 'expo-crypto';
import { pbkdf2, pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

/**
 * v4.2 — SUPER SECURITY upgrade: the hidden-folder password hash moved from
 * a single salted SHA-256 to PBKDF2-SHA256 (100k iterations, 32-byte key).
 *
 * A single fast hash lets a root attacker brute-force a 4-6 digit PIN in
 * milliseconds on a GPU; PBKDF2's 100k rounds make each guess cost ~100ms of
 * CPU on-device and far more at scale, which is the whole point of a KDF.
 *
 * Format: `v2$<iterations>$<saltHex>$<hashHex>`. Old rows (plain hex from the
 * v2.1 single SHA-256) still verify through the legacy path, and every
 * successful legacy verify is transparently UPGRADED to v2 by the caller
 * (settingsStore.verifyHiddenPassword) — no user action needed.
 *
 * v6.2 — the CHUNKED variants (hashPasswordAsync / verifyPasswordAsync): the
 * one-shot pbkdf2() blocks the JS thread for the WHOLE 100k rounds — on a
 * mid/low-end phone that is a multi-second total freeze (dead keypad, frozen
 * animation), which is exactly why the app-lock PIN felt broken («لا يعمل»).
 * The chunked loop yields to the event loop every CHUNK_ITERATIONS rounds so
 * animations, haptics and touches keep flowing while the KDF grinds. Same
 * math, same output (unit-tested for equality against the one-shot).
 */

/** PBKDF2 iteration count (the work factor — the upgrade's whole point). */
export const PBKDF2_ITERATIONS = 100_000;

/** How often (ms) the async KDF hands the thread back to the UI. */
const KDF_ASYNC_TICK_MS = 10;

/** Random 16-byte hex salt for the hidden-folder password. */
export async function newSalt(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(16);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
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
 */
function runKdf(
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
    return { ok: hashPasswordV2(pw, parts[2], iterations) === hash };
  }
  const legacyOk = (await hashPasswordLegacy(pw, salt)) === hash;
  if (!legacyOk) {
    return { ok: false };
  }
  return { ok: true, upgrade: { salt, hash: hashPasswordV2(pw, salt) } };
}

/** v6.2 — the FREEZE-FREE verifyPassword (chunked KDF under the hood). */
export async function verifyPasswordAsync(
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
    const digest = await runKdf(pw, parts[2], iterations);
    return {
      ok: `v2$${iterations}$${parts[2]}$${toHex(digest)}` === hash,
    };
  }
  const legacyOk = (await hashPasswordLegacy(pw, salt)) === hash;
  if (!legacyOk) {
    return { ok: false };
  }
  const digest = await runKdf(pw, salt, PBKDF2_ITERATIONS);
  return { ok: true, upgrade: { salt, hash: `v2$${PBKDF2_ITERATIONS}$${salt}$${toHex(digest)}` } };
}

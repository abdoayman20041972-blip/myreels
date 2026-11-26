import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { constantTimeEqual, runKdf } from './hiddenFolder';

/**
 * v6.5 — the app-lock PIN's OWN hash scheme (pin1$).
 *
 * v6.2–v6.4 ground the 4-digit PIN through chunked JS PBKDF2. On Hermes (no
 * JIT) that is 100s of ms per verify at 20k rounds — and any row created
 * before v6.4 still stores 100k, which on a weak phone is the reported
 * «فتح القفل أو عمل كلمة سر تأخذ ست ثواني» wait.
 *
 * The honest security math: the PIN has EXACTLY 10,000 possible values, so
 * NO KDF makes it strong — an offline attacker with the DB brute-forces all
 * 10k candidates in seconds even at 100k PBKDF2 rounds. What actually
 * protects the gate is the ONLINE lockout (5 wrong tries → 30s cooldown,
 * escalating), which stays. Meanwhile the vault's real secret (its AES key)
 * never derives from this PIN at all — it lives in the Android Keystore.
 *
 * So the PIN row now uses one NATIVE SHA-256 (expo-crypto, ~1ms): salted,
 * format-pinned, and impossible to mistake for the hidden-folder password's
 * PBKDF2 rows. Existing PBKDF2 rows keep verifying (the chunked path — a
 * user upgrading from v6.4 pays their old row's cost ONE last time) and are
 * transparently re-hashed to pin1$ on that first successful verify; rows
 * re-set from settings are instant from the start.
 *
 * Format: `pin1$<saltHex>$<sha256Hex>` where sha256 = SHA-256("<salt>:<pin>").
 */

const APP_PIN_HASH_PREFIX = 'pin1$';
/**
 * pin2$ — the same salted SHA-256, additionally bound to a random 256-bit
 * PEPPER that lives in expo-secure-store (Android Keystore-backed), never in
 * the SQLite DB. A stolen DB/backup alone can no longer be brute-forced
 * offline (10k PINs fall in seconds without the pepper). pin1$ rows verify
 * as before and migrate to pin2$ on the next successful unlock. If the
 * Keystore is unreachable the hash silently falls back to pin1$ so the lock
 * can never become unusable because of it.
 *
 * Format: `pin2$<saltHex>$<sha256Hex>`, sha256 = SHA-256("<pepper>:<salt>:<pin>").
 */
const APP_PIN2_HASH_PREFIX = 'pin2$';
const PEPPER_ALIAS = 'myreels_applock_pepper_v1';

/** The Keystore pepper could not be read: a verify cannot say right or wrong. */
export class PepperUnavailableError extends Error {
  constructor() {
    super('app lock pepper unavailable');
    this.name = 'PepperUnavailableError';
  }
}

let pepperPromise: Promise<string | null> | null = null;

async function loadOrCreatePepper(): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(PEPPER_ALIAS);
    if (stored && /^[0-9a-f]{64}$/.test(stored)) {
      return stored;
    }
    const fresh = toHex(await Crypto.getRandomBytesAsync(32));
    await SecureStore.setItemAsync(PEPPER_ALIAS, fresh);
    // Trust it only if it really persisted (read-back), else fall back.
    const check = await SecureStore.getItemAsync(PEPPER_ALIAS);
    return check === fresh ? fresh : null;
  } catch {
    return null;
  }
}

/** The Keystore-held pepper (cached once found), or null when unavailable. */
function getPepper(): Promise<string | null> {
  if (!pepperPromise) {
    pepperPromise = loadOrCreatePepper().then((p) => {
      if (p === null) {
        pepperPromise = null; // retry next time; never cache a failure
      }
      return p;
    });
  }
  return pepperPromise;
}

/** Test hook: forget the cached pepper. */
export function resetPepperCacheForTests(): void {
  pepperPromise = null;
}

/** Random 16-byte hex salt (same generator as the password flows). */
async function newPinSalt(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(16);
  return toHex(bytes);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Is this row a pin1$ row? (The fast path.) */
export function isPin1Row(hash: string): boolean {
  return hash.startsWith(APP_PIN_HASH_PREFIX);
}

/** Is this row a Keystore-pepper-bound pin2$ row? */
export function isPin2Row(hash: string): boolean {
  return hash.startsWith(APP_PIN2_HASH_PREFIX);
}

/** Hashes a 4-digit PIN: pin2$ (pepper-bound) when the Keystore answers,
 *  else the pin1$ fallback. */
export async function hashAppPinAsync(pin: string): Promise<{ salt: string; hash: string }> {
  const salt = await newPinSalt();
  const pepper = await getPepper();
  if (pepper) {
    const digest = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${pepper}:${salt}:${pin}`,
    );
    return { salt, hash: `${APP_PIN2_HASH_PREFIX}${salt}$${digest}` };
  }
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${salt}:${pin}`,
  );
  return { salt, hash: `${APP_PIN_HASH_PREFIX}${salt}$${digest}` };
}

type VerifyAppPinResult = {
  ok: boolean;
  /** A ready pin1$ row (same PIN) when the stored row was an older format —
   * the caller persists it so the NEXT verify is instant. */
  upgrade?: { salt: string; hash: string };
};

/**
 * Verifies a PIN against a stored row (pin1$ fast path; v2$ PBKDF2 and the
 * v2.1 legacy single-SHA rows fall through to the chunked grinder once, then
 * hand back an upgrade).
 */
export async function verifyAppPinAsync(
  pin: string,
  salt: string,
  hash: string,
): Promise<VerifyAppPinResult> {
  if (isPin2Row(hash)) {
    const parts = hash.split('$');
    const pepper = parts.length === 3 ? await getPepper() : null;
    if (parts.length === 3 && !pepper) {
      // The Keystore did not answer: that is NOT a wrong PIN. Throwing keeps
      // the attempt out of the lockout counter (callers treat it as an error).
      throw new PepperUnavailableError();
    }
    if (!pepper) {
      return { ok: false }; // malformed row
    }
    const digest = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${pepper}:${parts[1]}:${pin}`,
    );
    return { ok: constantTimeEqual(`${APP_PIN2_HASH_PREFIX}${parts[1]}$${digest}`, hash) };
  }
  if (isPin1Row(hash)) {
    const parts = hash.split('$');
    if (parts.length !== 3) {
      return { ok: false };
    }
    const digest = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${parts[1]}:${pin}`,
    );
    if (!constantTimeEqual(`${APP_PIN_HASH_PREFIX}${parts[1]}$${digest}`, hash)) {
      return { ok: false };
    }
    // Migrate to the Keystore-bound pin2$ row when the Keystore is there.
    const upgraded = await hashAppPinAsync(pin);
    return isPin2Row(upgraded.hash) ? { ok: true, upgrade: upgraded } : { ok: true };
  }
  // ── legacy: v2$ PBKDF2 («v2$<iterations>$<salt>$<hash>») ──
  if (hash.startsWith('v2$')) {
    const parts = hash.split('$');
    if (parts.length !== 4) {
      return { ok: false };
    }
    const iterations = Number(parts[1]);
    if (!Number.isFinite(iterations) || iterations <= 0) {
      return { ok: false };
    }
    const digest = await runKdf(pin, parts[2], iterations);
    if (`v2$${iterations}$${parts[2]}$${toHex(digest)}` !== hash) {
      return { ok: false };
    }
    const upgraded = await hashAppPinAsync(pin);
    return { ok: true, upgrade: upgraded };
  }
  // ── legacy: v2.1 single salted SHA-256 (hex) ──
  const legacyDigest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${salt}:${pin}`,
  );
  if (legacyDigest !== hash) {
    return { ok: false };
  }
  const upgraded = await hashAppPinAsync(pin);
  return { ok: true, upgrade: upgraded };
}

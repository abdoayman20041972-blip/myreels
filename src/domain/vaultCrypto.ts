/**
 * v4.2 — vault encryption, PURE logic (no device APIs).
 *
 * Everything the crypto layer needs to DECIDE is here so it is unit-testable:
 * the on-disk name conventions, the file-header magic, byte<->hex/base64
 * codecs, the at-rest size cap, and the hidden-password lockout policy.
 *
 * On-disk format (a vault file named `<display>.mrlc`):
 *   bytes 0..4   magic  'M','R','L','C', 0x01 (version)
 *   bytes 5..16  12-byte GCM nonce
 *   bytes 17..   AES-256-GCM ciphertext || 16-byte tag
 * The key never touches disk: it lives in the Android Keystore via
 * expo-secure-store (see services/vaultCrypto).
 *
 * Thumbnails live beside their photo as `<display>.thumb.mrlc` and are
 * excluded from vault listings (they are only addressed through their owner).
 */

/** Marker appended to a vault file's name once its content is encrypted. */
export const ENCRYPTED_SUFFIX = '.mrlc';
/** Sibling thumbnail of an encrypted photo (`<display>.thumb.mrlc`). */
const THUMB_SUFFIX = '.thumb.mrlc';

/** The 5-byte magic+version header every encrypted vault file starts with. */
export const VAULT_MAGIC = new Uint8Array([0x4d, 0x52, 0x4c, 0x43, 0x01]);
/** GCM nonce length (NIST recommendation for AES-GCM). */
export const GCM_NONCE_BYTES = 12;
/** Master key length (AES-256). */
export const MASTER_KEY_BYTES = 32;

/** Files above this size are NOT encrypted at rest (JS throughput ~tens of
 * MB/s; a multi-hundred-MB vault movie would block for too long). They stay
 * app-private — invisible to every other app — and are reported honestly. */
export const MAX_ENCRYPT_BYTES = 50 * 1024 * 1024;

/** Pixel width of the encrypted grid thumbnails (height follows aspect). */
export const THUMB_WIDTH_PX = 480;

// ── name conventions ────────────────────────────────────────────────────────

export function isEncryptedName(filename: string): boolean {
  return filename.endsWith(ENCRYPTED_SUFFIX);
}

/** 'photo.jpg.mrlc' -> 'photo.jpg' (plaintext names pass through). */
export function displayNameOf(filename: string): string {
  if (isEncryptedName(filename)) {
    return filename.slice(0, -ENCRYPTED_SUFFIX.length);
  }
  return filename;
}

/** Encrypted file name for a display name ('photo.jpg' -> 'photo.jpg.mrlc'). */
export function encryptedNameOf(displayName: string): string {
  return isEncryptedName(displayName) ? displayName : `${displayName}${ENCRYPTED_SUFFIX}`;
}

/** The sibling thumbnail file name of an encrypted photo entry file name. */
export function thumbNameOf(entryFileName: string): string {
  // entryFileName may be either 'photo.jpg.mrlc' or 'photo.jpg'.
  const base = displayNameOf(entryFileName);
  return `${base}${THUMB_SUFFIX}`;
}

/** True when a directory-listing name is a thumbnail (never an entry). */
export function isThumbName(filename: string): boolean {
  return filename.endsWith(THUMB_SUFFIX);
}

// ── header checks ───────────────────────────────────────────────────────────

/** True when `bytes` starts with the vault magic (a whole-file read prefix). */
export function hasVaultMagic(bytes: Uint8Array): boolean {
  if (bytes.length < VAULT_MAGIC.length) {
    return false;
  }
  for (let i = 0; i < VAULT_MAGIC.length; i += 1) {
    if (bytes[i] !== VAULT_MAGIC[i]) {
      return false;
    }
  }
  return true;
}

// ── codecs (pure; RN has no atob/btoa for binary safety) ───────────────────

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length === 0) {
    return new Uint8Array(0);
  }
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error('invalid hex string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Chunked base64 (RFC 4648, padded) — fast enough for multi-MB payloads. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[b2 & 0x3f] : '=';
  }
  return out;
}

/** data-URI mime for a display filename ('.heic' etc. fall back to jpeg). */
export function imageMimeFor(displayName: string): string {
  const ext = displayName.slice(displayName.lastIndexOf('.') + 1).toLowerCase();
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'heic':
    case 'heif':
      return 'image/heic';
    case 'bmp':
      return 'image/bmp';
    default:
      return 'image/jpeg';
  }
}

// ── at-rest policy ──────────────────────────────────────────────────────────

/** Whether a vault file of this byte size should be encrypted at rest. */
export function shouldEncryptAtRest(sizeBytes: number): boolean {
  // Full-review fix 3 — the cap above is REAL now (it used to be dead code
  // while every photo was sealed whole-file, a ~3x-size memory peak that
  // could kill the app on a big import). An over-cap photo is NOT encrypted:
  // it stays sandboxed app-private (invisible to every other app) and the
  // import reports it honestly so the UI can say so.
  return Number.isFinite(sizeBytes) && sizeBytes > 0 && sizeBytes <= MAX_ENCRYPT_BYTES;
}

// ── hidden-password lockout (super security) ────────────────────────────────

/** Consecutive wrong attempts before the cooldown engages. */
export const PW_MAX_ATTEMPTS = 5;
/** Cooldown length of the FIRST lockout. */
export const PW_LOCKOUT_MS = 30_000;
/** Escalating cooldown ladder: each further run of wrong tries (after a
 *  lockout, without a success in between) locks for the next, longer step.
 *  The last step repeats. A correct answer resets the ladder. */
const PW_LOCKOUT_LADDER_MS = [30_000, 120_000, 600_000, 1_800_000, 3_600_000] as const;

/** Cooldown for a given escalation level (0 = first lockout). */
function lockoutDurationMs(level: number): number {
  const i = Math.min(Math.max(0, Math.floor(level) || 0), PW_LOCKOUT_LADDER_MS.length - 1);
  return PW_LOCKOUT_LADDER_MS[i];
}

export type PwLockoutState = {
  /** Wrong attempts in the current run (0..PW_MAX_ATTEMPTS). */
  fails: number;
  /** Epoch-ms until which submits are refused (0 = not locked). */
  lockedUntil: number;
  /** How many lockouts happened since the last success (escalation step). */
  level?: number;
};

// Monotonic guard: the wall clock can be moved by the user to skip a
// cooldown. Within one process we also remember a monotonic deadline
// (performance.now never follows the wall clock) keyed by the lockedUntil it
// belongs to. Across a reboot only the wall deadline survives (no native
// monotonic source is reachable from JS).
const monoDeadlines = new Map<number, { until: number; duration: number }>();

function monoNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** The next state after an attempt: wrong bumps the counter (locking at the
 * cap, resetting the counter and escalating the level); right clears all. */
export function nextPwLockoutState(
  state: PwLockoutState,
  now: number,
  correct: boolean,
): PwLockoutState {
  if (correct) {
    monoDeadlines.clear();
    return { fails: 0, lockedUntil: 0, level: 0 };
  }
  const level = state.level ?? 0;
  const fails = state.fails + 1;
  if (fails >= PW_MAX_ATTEMPTS) {
    const duration = lockoutDurationMs(level);
    const lockedUntil = now + duration;
    monoDeadlines.set(lockedUntil, { until: monoNow() + duration, duration });
    return { fails: 0, lockedUntil, level: level + 1 };
  }
  return { fails, lockedUntil: 0, level };
}

/** Milliseconds still to wait (0 = free to try again). */
export function pwLockRemainingMs(lockedUntil: number, now: number): number {
  const wall = Math.max(0, lockedUntil - now);
  const mono = monoDeadlines.get(lockedUntil);
  if (!mono) {
    return wall;
  }
  // A forward clock change cannot shorten the wait; a backward one cannot
  // stretch it beyond the cooldown itself.
  const monoRemaining = Math.max(0, mono.until - monoNow());
  return Math.min(mono.duration, Math.max(wall, monoRemaining));
}

/** v6.0 — remaining lockout ms measured from NOW. A thin convenience for UI
 * code: keeps Date.now() out of component bodies (the react-compiler purity
 * rule forbids impure calls in render-adjacent component code). */
export function pwLockRemainingFromNow(lockedUntil: number): number {
  return pwLockRemainingMs(lockedUntil, Date.now());
}

/**
 * v4.2 — hidden-folder password service (PBKDF2 upgrade).
 * expo-crypto is mocked globally (jest.setup.js) with a REAL SHA-256 (node:crypto),
 * so the LEGACY path tests exercise OUR service logic; the v2 path runs the
 * real @noble/hashes pbkdf2 (pure JS) with small iteration counts for speed,
 * plus one full-strength hash to validate the production format.
 */
import { createHash } from 'crypto';
import {
  hashPassword,
  hashPasswordAsync,
  constantTimeEqual,
  hashPasswordLegacy,
  hashPasswordV2,
  newSalt,
  PBKDF2_ITERATIONS,
  verifyPassword,
  verifyPasswordAsync,
} from '../services/hiddenFolder';

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('hiddenFolder password service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('newSalt returns a 32-char hex string', async () => {
    const salt = await newSalt();
    expect(salt).toMatch(/^[0-9a-f]{32}$/);
  });

  it('hashPassword returns the v2 PBKDF2 format (salt + hash pair)', async () => {
    const { salt, hash } = await hashPassword('1234');
    expect(salt).toMatch(/^[0-9a-f]{32}$/);
    expect(hash).toMatch(new RegExp(`^v2\\$${PBKDF2_ITERATIONS}\\$${salt}\\$[0-9a-f]{64}$`));
  });

  it('hashPassword with an explicit salt keeps that salt', async () => {
    const { salt, hash } = await hashPassword('1234', 'abcdef0123456789abcdef0123456789');
    expect(salt).toBe('abcdef0123456789abcdef0123456789');
    expect(hash.startsWith(`v2$${PBKDF2_ITERATIONS}$${salt}$`)).toBe(true);
  });

  it('verifyPassword accepts the right password and rejects a wrong one (v2)', async () => {
    const { salt, hash } = await hashPassword('1234');
    await expect(verifyPassword('1234', salt, hash)).resolves.toEqual({ ok: true });
    await expect(verifyPassword('9999', salt, hash)).resolves.toEqual({ ok: false });
  });

  it('v2 verification never offers an upgrade (already current)', async () => {
    const { salt, hash } = await hashPassword('1234');
    const result = await verifyPassword('1234', salt, hash);
    expect(result.upgrade).toBeUndefined();
  });

  it('different salts produce different hashes for the same password', () => {
    const h1 = hashPasswordV2('1234', 'salt-one', 10);
    const h2 = hashPasswordV2('1234', 'salt-two', 10);
    expect(h1).not.toBe(h2);
  });

  it('LEGACY single-SHA256 rows still verify and offer a v2 upgrade', async () => {
    const salt = await newSalt();
    // What v2.1 stored: plain SHA-256(salt:pw) hex (real digest via node:crypto mock).
    const legacyHash = await hashPasswordLegacy('1234', salt);
    expect(legacyHash).toBe(sha(`${salt}:1234`));

    const ok = await verifyPassword('1234', salt, legacyHash);
    expect(ok.ok).toBe(true);
    expect(ok.upgrade).toBeDefined();
    expect(ok.upgrade?.salt).toBe(salt); // same salt, hardened hash
    expect(ok.upgrade?.hash.startsWith(`v2$${PBKDF2_ITERATIONS}$${salt}$`)).toBe(true);

    const wrong = await verifyPassword('9999', salt, legacyHash);
    expect(wrong.ok).toBe(false);
    expect(wrong.upgrade).toBeUndefined();
  });

  it('a corrupt v2 row (bad part count) is rejected, never crashes', async () => {
    await expect(verifyPassword('1234', 'aa', 'v2$1000$only-one-part')).resolves.toEqual({
      ok: false,
    });
    await expect(verifyPassword('1234', 'aa', 'v2$NaN$bb$cc')).resolves.toEqual({ ok: false });
  });
});

// ---------------------------------------------------------------------------
// v6.4 — the ITERATION REBALANCE (100k → 20k) and the transparent downgrade.
// The user report: «كلمة المرور تقول جار التحقق ولا ينتهي التحقق» — the old
// count ground for seconds on weak phones. New hashes use 20k; an old heavy
// row that verifies hands back a 20k re-hash (same salt) to persist.
// ---------------------------------------------------------------------------

describe('hiddenFolder v6.4 — iteration rebalance + downgrade', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('new hashes are ground at the rebalanced 20k count', () => {
    expect(PBKDF2_ITERATIONS).toBe(20_000);
  });

  it('verifyPasswordAsync resolves a CURRENT-count row with NO downgrade', async () => {
    const { salt, hash } = await hashPasswordAsync('1234', 'abcdef0123456789abcdef0123456789');
    const result = await verifyPasswordAsync('1234', salt, hash);
    expect(result).toEqual({ ok: true });
    expect(result.downgrade).toBeUndefined();
  });

  it('verifyPasswordAsync offers a 20k DOWNGRADE for an old 100k row', async () => {
    const salt = 'abcdef0123456789abcdef0123456789';
    // What v6.2/v6.3 stored: 100k iterations.
    const heavyHash = hashPasswordV2('1234', salt, 100_000);
    expect(heavyHash.startsWith('v2$100000$')).toBe(true);

    const result = await verifyPasswordAsync('1234', salt, heavyHash);
    expect(result.ok).toBe(true);
    expect(result.downgrade).toBeDefined();
    expect(result.downgrade?.salt).toBe(salt); // SAME salt — just fewer rounds
    expect(result.downgrade?.hash.startsWith(`v2$${PBKDF2_ITERATIONS}$${salt}$`)).toBe(true);
    // The downgraded hash is a VALID v2 row at the new count...
    expect(await verifyPasswordAsync('1234', salt, result.downgrade!.hash)).toEqual({ ok: true });
    // ...and a WRONG password still fails against it.
    const wrong = await verifyPasswordAsync('9999', salt, result.downgrade!.hash);
    expect(wrong.ok).toBe(false);
  });

  it('a row ALREADY at the current count never downgrades again', async () => {
    const salt = 'abcdef0123456789abcdef0123456789';
    const slimHash = hashPasswordV2('1234', salt, PBKDF2_ITERATIONS);
    const result = await verifyPasswordAsync('1234', salt, slimHash);
    expect(result.ok).toBe(true);
    expect(result.downgrade).toBeUndefined();
  });

  it('a wrong password against a heavy row gets NO downgrade either', async () => {
    const salt = 'abcdef0123456789abcdef0123456789';
    const heavyHash = hashPasswordV2('1234', salt, 100_000);
    const result = await verifyPasswordAsync('9999', salt, heavyHash);
    expect(result.ok).toBe(false);
    expect(result.downgrade).toBeUndefined();
  });

  it('the async paths still match the one-shot hashes exactly (format stability)', async () => {
    const salt = 'abcdef0123456789abcdef0123456789';
    const { hash } = await hashPasswordAsync('secret', salt);
    expect(hash).toBe(hashPasswordV2('secret', salt, PBKDF2_ITERATIONS));
  });
});

describe('H-18: constant-time comparison + exact (untrimmed) verification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('constantTimeEqual agrees with === on equal/different strings', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
    // A difference in the LAST character is caught (===-style early exit
    // is exactly what this helper removes).
    const hash = 'a'.repeat(64);
    expect(constantTimeEqual(hash, 'a'.repeat(63) + 'b')).toBe(false);
    expect(constantTimeEqual(hash, hash)).toBe(true);
  });

  it('a password with leading/trailing spaces hashes and verifies EXACTLY', async () => {
    const { salt, hash } = await hashPasswordAsync(' 1234 ');
    await expect(verifyPasswordAsync(' 1234 ', salt, hash)).resolves.toEqual({ ok: true });
    await expect(verifyPasswordAsync('1234', salt, hash)).resolves.toEqual({ ok: false });
  }, 20000);

  it('the legacy (single SHA-256) path also compares exactly, spaces included', async () => {
    const legacy = await hashPasswordLegacy(' 12 ', 'salt');
    await expect(verifyPasswordAsync(' 12 ', 'salt', legacy)).resolves.toMatchObject({ ok: true });
    await expect(verifyPasswordAsync('12', 'salt', legacy)).resolves.toEqual({ ok: false });
  });
});

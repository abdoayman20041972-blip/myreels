/**
 * v4.2 — hidden-folder password service (PBKDF2 upgrade).
 * expo-crypto is mocked globally (jest.setup.js) with a deterministic fake,
 * so the LEGACY path tests exercise OUR service logic; the v2 path runs the
 * real @noble/hashes pbkdf2 (pure JS) with small iteration counts for speed,
 * plus one full-strength hash to validate the production format.
 */
import {
  hashPassword,
  hashPasswordLegacy,
  hashPasswordV2,
  newSalt,
  PBKDF2_ITERATIONS,
  verifyPassword,
} from '../services/hiddenFolder';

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
    // What v2.1 stored: plain SHA-256(salt:pw) hex (mocked digest here).
    const legacyHash = await hashPasswordLegacy('1234', salt);
    expect(legacyHash).toBe(`sha(${salt}:1234)`);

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

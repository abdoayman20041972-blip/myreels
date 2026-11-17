/**
 * v6.5 — the app-lock PIN's OWN hash scheme (services/appPin).
 *
 * The jest.setup mock makes expo-crypto deterministic:
 *   digestStringAsync(SHA256, s) === `sha(${s})`
 * so the pin1$ rows are fully predictable here — the tests pin the FORMAT,
 * the fast path, and the two legacy migration paths (v2$ PBKDF2 and the
 * v2.1 plain hex row) that upgrade to pin1$ after one successful verify.
 */
import { hashAppPinAsync, isPin1Row, verifyAppPinAsync } from '../services/appPin';
import { hashPasswordV2 } from '../services/hiddenFolder';

describe('pin1$ rows (v6.5)', () => {
  it('hashes a 4-digit PIN into the pin1$ format', async () => {
    const { salt, hash } = await hashAppPinAsync('1234');
    expect(salt).toMatch(/^[0-9a-f]{32}$/);
    expect(hash).toBe(`pin1$${salt}$sha(${salt}:1234)`);
    expect(isPin1Row(hash)).toBe(true);
  });

  it('the fast path verifies instantly and needs no upgrade', async () => {
    const { salt, hash } = await hashAppPinAsync('9876');
    const result = await verifyAppPinAsync('9876', salt, hash);
    expect(result).toEqual({ ok: true });
    const wrong = await verifyAppPinAsync('0000', salt, hash);
    expect(wrong).toEqual({ ok: false });
  });

  it('a malformed pin1$ row simply fails', async () => {
    const result = await verifyAppPinAsync('1234', 'aa', 'pin1$broken');
    expect(result).toEqual({ ok: false });
  });
});

describe('legacy v2$ rows upgrade to pin1$ (v6.5)', () => {
  it('a correct PIN verifies once and hands back the pin1$ upgrade', async () => {
    // One real PBKDF2 row at a TINY iteration count (fast in tests).
    const row = hashPasswordV2('4321', 'deadbeef', 3);
    expect(isPin1Row(row)).toBe(false);
    const result = await verifyAppPinAsync('4321', 'deadbeef', row);
    expect(result.ok).toBe(true);
    expect(result.upgrade).toBeDefined();
    expect(isPin1Row(result.upgrade!.hash)).toBe(true);
    // The upgraded row itself verifies.
    const again = await verifyAppPinAsync('4321', result.upgrade!.salt, result.upgrade!.hash);
    expect(again).toEqual({ ok: true });
  });

  it('a wrong PIN against a v2$ row fails with NO upgrade', async () => {
    const row = hashPasswordV2('4321', 'deadbeef', 3);
    const result = await verifyAppPinAsync('1111', 'deadbeef', row);
    expect(result).toEqual({ ok: false });
  });
});

describe('legacy plain-SHA rows upgrade to pin1$ (v6.5)', () => {
  it('a correct legacy verify upgrades; a wrong one fails', async () => {
    // The v2.1 format was a single salted SHA-256 hex — the jest mock makes
    // it `sha(<salt>:<pin>)`.
    const legacyHash = `sha(cafecafe:2468)`;
    const ok = await verifyAppPinAsync('2468', 'cafecafe', legacyHash);
    expect(ok.ok).toBe(true);
    expect(isPin1Row(ok.upgrade!.hash)).toBe(true);
    const bad = await verifyAppPinAsync('0000', 'cafecafe', legacyHash);
    expect(bad).toEqual({ ok: false });
  });
});

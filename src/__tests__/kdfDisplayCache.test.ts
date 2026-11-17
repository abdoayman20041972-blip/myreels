import {
  hashPasswordV2,
  hashPasswordAsync,
  verifyPasswordAsync,
  PBKDF2_ITERATIONS,
} from '@/services/hiddenFolder';
import {
  DOWNSAMPLE_THRESHOLD_BYTES,
  shouldDownsample,
} from '@/domain/decryptedCache';

/**
 * v6.2 — the FREEZE-FREE KDF and the display-cache thresholds.
 *
 * The async PBKDF2 (pbkdf2Async, asyncTick 10ms) must produce EXACTLY the
 * same output as the synchronous one-shot — the whole lock-screen fix
 * depends on it (same hashes verify, nothing re-sets).
 */
describe('v6.2 freeze-free PBKDF2 (async-tick engine)', () => {
  it('hashPasswordAsync matches the one-shot hashPasswordV2 (same salt)', async () => {
    const salt = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const sync = hashPasswordV2('4242', salt);
    const asynced = await hashPasswordAsync('4242', salt);
    expect(asynced.salt).toBe(salt);
    expect(asynced.hash).toBe(sync);
  }, 20000);

  it('verifyPasswordAsync accepts a correct PIN and rejects a wrong one', async () => {
    const salt = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
    const hash = hashPasswordV2('9090', salt);
    await expect(verifyPasswordAsync('9090', salt, hash)).resolves.toEqual({ ok: true });
    await expect(verifyPasswordAsync('9091', salt, hash)).resolves.toEqual({ ok: false });
  }, 20000);

  it('verifyPasswordAsync honors the iteration count encoded in the row', async () => {
    // A low-iteration row (legacy/edited) still verifies through the async
    // path — and being BELOW the current count, it earns no downgrade.
    const salt = 'abcdef0123456789abcdef0123456789';
    const hash = hashPasswordV2('1357', salt, 500);
    await expect(verifyPasswordAsync('1357', salt, hash)).resolves.toEqual({ ok: true });
  });

  it('malformed v2 rows fail closed', async () => {
    await expect(verifyPasswordAsync('1234', 'x', 'v2$0$abc$def')).resolves.toEqual({ ok: false });
    await expect(verifyPasswordAsync('1234', 'x', 'v2$bad$salt$hash')).resolves.toEqual({ ok: false });
    await expect(verifyPasswordAsync('1234', 'x', 'v2$1000$only-three')).resolves.toEqual({ ok: false });
  });

  it('v6.4 — the work factor is the rebalanced 20k rounds (fast on weak phones, still a KDF)', () => {
    expect(PBKDF2_ITERATIONS).toBe(20_000);
  });
});

describe('v6.2 display-cache downsample threshold', () => {
  it('small files pass through untouched', () => {
    expect(shouldDownsample(0)).toBe(false);
    expect(shouldDownsample(200 * 1024)).toBe(false);
    expect(shouldDownsample(DOWNSAMPLE_THRESHOLD_BYTES)).toBe(false);
  });

  it('camera-sized photos get downsampled', () => {
    expect(shouldDownsample(DOWNSAMPLE_THRESHOLD_BYTES + 1)).toBe(true);
    expect(shouldDownsample(3 * 1024 * 1024)).toBe(true);
    expect(shouldDownsample(12 * 1024 * 1024)).toBe(true);
  });
});

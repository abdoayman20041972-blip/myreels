/**
 * 8.0.0 Phase 2 (F1) — the master key is NEVER replaced while anything sealed
 * with it may exist. A missing or corrupt Keystore entry used to be "fixed"
 * by creating a new key, orphaning every encrypted video and photo.
 */
type VaultCryptoModule = typeof import('../services/vaultCrypto');
type SecureStoreMock = { getItemAsync: jest.Mock; setItemAsync: jest.Mock };
type ProbeMock = { encryptedDataMayExist: jest.Mock };

function fresh(): { mod: VaultCryptoModule; ss: SecureStoreMock; probe: ProbeMock } {
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports */
  return {
    mod: require('../services/vaultCrypto') as VaultCryptoModule,
    ss: require('expo-secure-store') as SecureStoreMock,
    probe: require('../services/encryptedDataProbe') as ProbeMock,
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

async function settle<T>(p: Promise<T>): Promise<T> {
  // the loader re-reads with 250/500/750ms pauses
  const guarded = p.then(
    (v) => ({ v }),
    (e) => ({ e }),
  );
  await jest.advanceTimersByTimeAsync(2000);
  const r = (await guarded) as { v?: T; e?: unknown };
  if ('e' in r) {
    throw r.e;
  }
  return r.v as T;
}

describe('F1: master key is never silently regenerated', () => {
  it('key unreadable + encrypted data exists: throws KeyUnavailableError and writes nothing', async () => {
    const { mod, ss, probe } = fresh();
    ss.getItemAsync.mockImplementation(async () => null);
    probe.encryptedDataMayExist.mockImplementation(async () => true);
    await expect(settle(mod.encryptBytes(new Uint8Array([1])))).rejects.toBeInstanceOf(
      mod.KeyUnavailableError,
    );
    expect(ss.setItemAsync).not.toHaveBeenCalled();
  });

  it('wrong-length stored key + encrypted data exists: the stored value is left alone', async () => {
    const { mod, ss, probe } = fresh();
    ss.getItemAsync.mockImplementation(async () => 'abcd');
    probe.encryptedDataMayExist.mockImplementation(async () => true);
    await expect(settle(mod.encryptBytes(new Uint8Array([1])))).rejects.toBeInstanceOf(
      mod.KeyUnavailableError,
    );
    expect(ss.setItemAsync).not.toHaveBeenCalled();
  });

  it('the failure is not cached: when the Keystore answers later, the ORIGINAL key is used', async () => {
    const { mod, ss, probe } = fresh();
    const hex = '11'.repeat(32);
    let answer: string | null = null;
    ss.getItemAsync.mockImplementation(async () => answer);
    probe.encryptedDataMayExist.mockImplementation(async () => true);
    await expect(settle(mod.encryptBytes(new Uint8Array([1])))).rejects.toBeInstanceOf(
      mod.KeyUnavailableError,
    );
    await jest.advanceTimersByTimeAsync(21_000); // past the fail-fast cooldown
    answer = hex;
    const sealed = await mod.encryptBytes(new Uint8Array([7, 7]));
    expect(ss.setItemAsync).not.toHaveBeenCalled();
    await expect(mod.decryptBytes(sealed)).resolves.toEqual(new Uint8Array([7, 7]));
  });

  it('true first use (nothing encrypted anywhere): the key is created once', async () => {
    const { mod, ss, probe } = fresh();
    let stored: string | null = null;
    ss.getItemAsync.mockImplementation(async () => stored);
    ss.setItemAsync.mockImplementation(async (_k: string, v: string) => {
      stored = v;
    });
    probe.encryptedDataMayExist.mockImplementation(async () => false);
    await settle(mod.encryptBytes(new Uint8Array([1])));
    expect(ss.setItemAsync).toHaveBeenCalledTimes(1);
  });

  it('a probe that cannot tell is treated as "encrypted data exists" (fails safe)', async () => {
    const { mod, ss, probe } = fresh();
    ss.getItemAsync.mockImplementation(async () => null);
    probe.encryptedDataMayExist.mockImplementation(async () => true);
    await expect(settle(mod.encryptBytes(new Uint8Array([1])))).rejects.toThrow(
      'vault master key unavailable',
    );
    expect(ss.setItemAsync).not.toHaveBeenCalled();
  });

  it('G2a: parallel first-use calls with a slow Keystore create exactly one key', async () => {
    const { mod, ss, probe } = fresh();
    let stored: string | null = null;
    ss.getItemAsync.mockImplementation(
      () => new Promise((r) => setTimeout(() => r(stored), 25)),
    );
    ss.setItemAsync.mockImplementation(async (_k: string, v: string) => {
      stored = v;
    });
    probe.encryptedDataMayExist.mockImplementation(async () => false);
    const all = Promise.all(
      Array.from({ length: 8 }, (_, i) => mod.encryptBytes(new Uint8Array([i]))),
    );
    const sealed = await settle(all);
    expect(ss.setItemAsync).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 8; i += 1) {
      await expect(mod.decryptBytes(sealed[i])).resolves.toEqual(new Uint8Array([i]));
    }
  });

  it('G2a: a key that shows up right before the write wins over a fresh one', async () => {
    const { mod, ss, probe } = fresh();
    const hex = '22'.repeat(32);
    let reads = 0;
    ss.getItemAsync.mockImplementation(async () => (++reads <= 4 ? null : hex));
    probe.encryptedDataMayExist.mockImplementation(async () => false);
    const sealed = await settle(mod.encryptBytes(new Uint8Array([5])));
    expect(ss.setItemAsync).not.toHaveBeenCalled();
    await expect(mod.decryptBytes(sealed)).resolves.toEqual(new Uint8Array([5]));
  });

  it('G2a: a new key that does not read back is NOT used', async () => {
    const { mod, ss, probe } = fresh();
    ss.getItemAsync.mockImplementation(async () => null); // the write "succeeds" but nothing persisted
    probe.encryptedDataMayExist.mockImplementation(async () => false);
    await expect(settle(mod.encryptBytes(new Uint8Array([1])))).rejects.toBeInstanceOf(
      mod.KeyUnavailableError,
    );
  });

  it('G2e: after a KeyUnavailableError a batch fails fast (no re-read pauses per item)', async () => {
    const { mod, ss, probe } = fresh();
    ss.getItemAsync.mockImplementation(async () => null);
    probe.encryptedDataMayExist.mockImplementation(async () => true);
    await expect(settle(mod.encryptBytes(new Uint8Array([1])))).rejects.toBeInstanceOf(
      mod.KeyUnavailableError,
    );
    const callsAfterFirst = ss.getItemAsync.mock.calls.length;
    for (let i = 0; i < 5; i += 1) {
      await expect(mod.encryptBytes(new Uint8Array([i]))).rejects.toBeInstanceOf(
        mod.KeyUnavailableError,
      );
    }
    expect(ss.getItemAsync.mock.calls.length).toBe(callsAfterFirst); // no timers, no reads
  });
});

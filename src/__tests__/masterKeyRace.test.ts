/**
 * H-01 (تقرير المرحلة 6) — the master-key creation race.
 *
 * getMasterKey() used to check the (empty) cache, then await
 * SecureStore.getItemAsync with NO lock: two parallel first-use callers
 * both read `null`, each generated its own random key, and the second
 * setItemAsync silently replaced the first in the Keystore — every file
 * sealed with the first key became PERMANENTLY undecryptable. The shared
 * in-flight promise must collapse N parallel first uses into ONE creation.
 *
 * Each test loads a FRESH module instance (jest.resetModules) because
 * masterKeyCache is module state that survives between tests otherwise.
 */

type VaultCryptoModule = typeof import('../services/vaultCrypto');
type SecureStoreMock = {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
};

/** A fresh vaultCrypto + the SecureStore mock instance it closed over. */
function freshService(): { mod: VaultCryptoModule; secureStore: SecureStoreMock } {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../services/vaultCrypto') as VaultCryptoModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const secureStore = require('expo-secure-store') as SecureStoreMock;
  return { mod, secureStore };
}

describe('H-01: parallel first-use master-key creation', () => {
  it('10 parallel seals on a cold cache create the key exactly ONCE and all 10 decrypt', async () => {
    const { mod, secureStore } = freshService();
    // A SLOW Keystore read widens the race window the old code lost.
    let stored: string | null = null;
    secureStore.setItemAsync.mockImplementation(async (_k: string, v: string) => {
      stored = v;
    });
    secureStore.getItemAsync.mockImplementation(
      async () =>
        await new Promise<string | null>((resolve) => {
          setTimeout(() => resolve(stored), 25);
        }),
    );
    const plains = Array.from({ length: 10 }, (_, i) => new Uint8Array([i, i + 1, i + 2]));
    const sealed = await Promise.all(plains.map((p) => mod.encryptBytes(p)));
    // ONE creation — a second write would mean a second key existed and the
    // first one is now lost forever (the exact data-loss bug).
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i += 1) {
      await expect(mod.decryptBytes(sealed[i])).resolves.toEqual(plains[i]);
    }
  });

  it('sequential seals reuse the one cached key (no extra Keystore writes)', async () => {
    const { mod, secureStore } = freshService();
    await mod.encryptBytes(new Uint8Array([1]));
    await mod.encryptBytes(new Uint8Array([2]));
    await mod.encryptBytes(new Uint8Array([3]));
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(1);
  });

  it('a FAILED creation is dropped and retried — the error is never cached', async () => {
    const { mod, secureStore } = freshService();
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('keystore busy'));
    await expect(mod.encryptBytes(new Uint8Array([1]))).rejects.toThrow('keystore busy');
    expect(secureStore.setItemAsync).not.toHaveBeenCalled();
    // The retry starts a FRESH load attempt and succeeds.
    await expect(mod.encryptBytes(new Uint8Array([2]))).resolves.toBeInstanceOf(Uint8Array);
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(1);
  });
});

/**
 * Full-review fix 8 — the vault master key against the GLOBAL key mocks
 * (jest.setup.js: the expo-secure-store stub persists `myreels.vault.*`
 * aliases, expo-crypto gives deterministic bytes, encryptedDataProbe is a
 * jest.fn). The probe default is "nothing encrypted" — the gap the review
 * flagged — so the not-replaceable guard is pinned here explicitly:
 *
 *  - first use creates a 32-byte key and every later read returns the SAME
 *    key (a silent replacement would orphan every sealed file);
 *  - a missing key while encrypted data MAY exist refuses with
 *    KeyUnavailableError and writes NOTHING to the Keystore.
 */
import * as SecureStore from 'expo-secure-store';
import { encryptedDataMayExist } from '../services/encryptedDataProbe';
import {
  KeyUnavailableError,
  getVaultMasterKey,
  resetMasterKeyStateForTests,
} from '../services/vaultCrypto';

const KEY_ALIAS = 'myreels.vault.master.v1';

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

const probe = encryptedDataMayExist as jest.Mock;
const setItem = SecureStore.setItemAsync as jest.Mock;

describe('vault master key vs the global mocks (full-review fix 8)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMasterKeyStateForTests();
    probe.mockResolvedValue(false);
  });

  it('first use creates a 32-byte key; a restart reads back the SAME key', async () => {
    const a = await getVaultMasterKey();
    expect(a).toHaveLength(32);

    // Simulate a process restart: the in-memory cache is gone but the
    // Keystore (the secure-store stub) persists.
    resetMasterKeyStateForTests();
    const b = await getVaultMasterKey();
    expect([...b]).toEqual([...a]);
  });

  it('a missing key with possible encrypted data: refuses and creates nothing', async () => {
    // Drop the key the previous test stored in the global mock store, so this
    // test starts from the genuinely-absent state it exercises.
    await SecureStore.deleteItemAsync(KEY_ALIAS);
    probe.mockResolvedValue(true);

    await expect(getVaultMasterKey()).rejects.toThrow(KeyUnavailableError);
    expect(setItem).not.toHaveBeenCalled();
  }, 10_000 /* the transient-outage re-read loop uses real pauses */);
});

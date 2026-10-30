/**
 * v2.1 — hidden-folder password: salt generation, hashing and verification.
 * expo-crypto is mocked globally (jest.setup.js) with a deterministic fake,
 * so these tests exercise OUR service logic, not the digest itself.
 */
import * as Crypto from 'expo-crypto';
import { hashPassword, newSalt, verifyPassword } from '../services/hiddenFolder';

describe('hiddenFolder password service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('newSalt returns a 32-char hex string', async () => {
    const salt = await newSalt();
    expect(salt).toMatch(/^[0-9a-f]{32}$/);
  });

  it('hashPassword hashes salt:password via the digest', async () => {
    const hash = await hashPassword('1234', 'abc');
    expect(Crypto.digestStringAsync).toHaveBeenCalledWith(
      Crypto.CryptoDigestAlgorithm.SHA256,
      'abc:1234',
    );
    expect(hash).toBe('sha(abc:1234)');
  });

  it('verifyPassword accepts the right password and rejects a wrong one', async () => {
    const salt = await newSalt();
    const hash = await hashPassword('1234', salt);
    await expect(verifyPassword('1234', salt, hash)).resolves.toBe(true);
    await expect(verifyPassword('9999', salt, hash)).resolves.toBe(false);
  });

  it('different salts produce different hashes for the same password', async () => {
    const h1 = await hashPassword('1234', 'salt-one');
    const h2 = await hashPassword('1234', 'salt-two');
    expect(h1).not.toBe(h2);
  });
});

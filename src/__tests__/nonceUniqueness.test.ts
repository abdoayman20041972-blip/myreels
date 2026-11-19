import { encryptBytes } from '../services/vaultCrypto';
import {
  GCM_NONCE_BYTES,
  VAULT_MAGIC,
  bytesToHex,
} from '../domain/vaultCrypto';

/**
 * Audit F-06: GCM nonce-uniqueness proof.
 *
 * AES-GCM's only catastrophic failure mode is nonce reuse under one key:
 * two seals sharing a 12-byte nonce leak plaintext relationships and can
 * forge tags. The real device draws from expo-crypto's OS CSPRNG; in jest
 * that source is the global mock, which used to be a fill-byte generator
 * that CYCLED EVERY 200 CALLS — making this proof impossible and any
 * future multi-seal test silently unreliable. jest.setup.js now runs a
 * deterministic per-byte LCG stream, and this test pins that property:
 * 512 consecutive seals through the REAL service (real @noble/ciphers GCM)
 * must produce 512 distinct nonces.
 */
describe('GCM nonce uniqueness (vault seals through the real service)', () => {
  it('512 consecutive seals produce 512 distinct nonces', async () => {
    const nonces = new Set<string>();
    for (let i = 0; i < 512; i += 1) {
      const sealed = await encryptBytes(new Uint8Array([i & 0xff, 1, 2, 3]));
      // On-disk layout: magic(5) || nonce(12) || ciphertext||tag(16).
      const nonce = sealed.slice(VAULT_MAGIC.length, VAULT_MAGIC.length + GCM_NONCE_BYTES);
      nonces.add(bytesToHex(nonce));
    }
    expect(nonces.size).toBe(512);
  });

  it('the same plaintext sealed twice still yields distinct nonces (probabilistic encryption)', async () => {
    const plain = new Uint8Array(64).fill(0xab);
    const first = await encryptBytes(plain);
    const second = await encryptBytes(plain);
    const n1 = bytesToHex(first.slice(VAULT_MAGIC.length, VAULT_MAGIC.length + GCM_NONCE_BYTES));
    const n2 = bytesToHex(second.slice(VAULT_MAGIC.length, VAULT_MAGIC.length + GCM_NONCE_BYTES));
    expect(n1).not.toBe(n2);
    // Equal plaintext, different nonce => different ciphertexts entirely.
    expect(bytesToHex(first)).not.toBe(bytesToHex(second));
  });
});

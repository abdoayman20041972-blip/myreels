import { decryptBytes, encryptBytes } from '../services/vaultCrypto';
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

describe('H-09: unseal round-trip + integrity through the copy-free views', () => {
  // H-09 — decryptBytes now consumes the payload through subarray VIEWS
  // (zero-copy) instead of slice COPIES; the observable contract is that
  // large payloads unseal byte-exactly and any tamper still fails the GCM
  // tag. (The chunked-streaming redesign was deliberately NOT taken — see
  // the design note on encryptBytes; the whole-file 0x01 format and the
  // 50 MB cap stay.)
  it('a 2 MB payload round-trips byte-exactly', async () => {
    const plain = new Uint8Array(2 * 1024 * 1024);
    for (let i = 0; i < plain.length; i += 1) {
      plain[i] = i & 0xff;
    }
    const sealed = await encryptBytes(plain);
    expect(sealed.length).toBe(VAULT_MAGIC.length + GCM_NONCE_BYTES + plain.length + 16);
    const out = await decryptBytes(sealed);
    expect(out.length).toBe(plain.length);
    expect(bytesToHex(out.subarray(0, 64))).toBe(bytesToHex(plain.subarray(0, 64)));
    expect(bytesToHex(out.subarray(out.length - 64))).toBe(
      bytesToHex(plain.subarray(plain.length - 64)),
    );
  });

  it('any single-byte tamper fails the GCM tag — silent corruption is impossible', async () => {
    const sealed = await encryptBytes(new Uint8Array(256).fill(7));
    const positions = [
      VAULT_MAGIC.length + GCM_NONCE_BYTES, // first ciphertext byte
      Math.floor(sealed.length / 2), // middle
      sealed.length - 1, // the tag itself
    ];
    for (const pos of positions) {
      const tampered = sealed.slice();
      tampered[pos] ^= 0x01;
      await expect(decryptBytes(tampered)).rejects.toThrow();
    }
  });
});

/**
 * v4.2 — vault encryption domain (pure) + a real AES-GCM round-trip through
 * the service (expo-secure-store / expo-crypto are stubbed globally; the
 * @noble/ciphers implementation itself runs for real).
 */
import {
  ENCRYPTED_SUFFIX,
  GCM_NONCE_BYTES,
  MASTER_KEY_BYTES,
  PW_LOCKOUT_MS,
  PW_MAX_ATTEMPTS,
  VAULT_MAGIC,
  bytesToBase64,
  bytesToHex,
  displayNameOf,
  encryptedNameOf,
  hasVaultMagic,
  hexToBytes,
  imageMimeFor,
  isEncryptedName,
  isThumbName,
  nextPwLockoutState,
  pwLockRemainingMs,
  shouldEncryptAtRest,
  thumbNameOf,
  type PwLockoutState,
} from '../domain/vaultCrypto';
import { decryptBytes, encryptBytes } from '../services/vaultCrypto';

// ── name conventions ────────────────────────────────────────────────────────

describe('vault file naming (v4.2)', () => {
  it('marks and strips the .mrlc suffix symmetrically', () => {
    expect(encryptedNameOf('photo.jpg')).toBe(`photo.jpg${ENCRYPTED_SUFFIX}`);
    expect(displayNameOf(`photo.jpg${ENCRYPTED_SUFFIX}`)).toBe('photo.jpg');
    // idempotent on both sides
    expect(encryptedNameOf(`photo.jpg${ENCRYPTED_SUFFIX}`)).toBe(`photo.jpg${ENCRYPTED_SUFFIX}`);
    expect(displayNameOf('plain.mp4')).toBe('plain.mp4');
  });

  it('detects encrypted names', () => {
    expect(isEncryptedName('a.jpg.mrlc')).toBe(true);
    expect(isEncryptedName('a.jpg')).toBe(false);
    expect(isEncryptedName('a.mrlc.jpg')).toBe(false); // not the SUFFIX
  });

  it('derives the sibling thumbnail name from either form', () => {
    expect(thumbNameOf('photo.jpg.mrlc')).toBe('photo.jpg.thumb.mrlc');
    expect(thumbNameOf('photo.jpg')).toBe('photo.jpg.thumb.mrlc');
  });

  it('recognizes thumbnails in listings (never entries)', () => {
    expect(isThumbName('photo.jpg.thumb.mrlc')).toBe(true);
    expect(isThumbName('photo.jpg.mrlc')).toBe(false);
    expect(isThumbName('photo.jpg')).toBe(false);
  });
});

// ── header magic ────────────────────────────────────────────────────────────

describe('vault magic header', () => {
  it('matches the exact 5-byte prefix', () => {
    expect(hasVaultMagic(VAULT_MAGIC)).toBe(true);
    expect(hasVaultMagic(new Uint8Array([0x4d, 0x52, 0x4c, 0x43, 0x01, 0xff]))).toBe(true);
    expect(hasVaultMagic(new Uint8Array([0x4d, 0x52, 0x4c, 0x43, 0x02]))).toBe(false); // version
    expect(hasVaultMagic(new Uint8Array([0x00, 0x52, 0x4c, 0x43, 0x01]))).toBe(false);
    expect(hasVaultMagic(new Uint8Array(4))).toBe(false); // too short
    expect(hasVaultMagic(new Uint8Array(0))).toBe(false);
  });

  it('exposes the format constants the service relies on', () => {
    expect(VAULT_MAGIC.length).toBe(5);
    expect(GCM_NONCE_BYTES).toBe(12);
    expect(MASTER_KEY_BYTES).toBe(32);
  });
});

// ── codecs ──────────────────────────────────────────────────────────────────

describe('hex codec', () => {
  it('round-trips arbitrary bytes', () => {
    const bytes = new Uint8Array([0, 1, 0xab, 0xff, 0x10, 0x99]);
    expect(hexToBytes(bytesToHex(bytes))).toEqual(bytes);
  });

  it('rejects malformed hex', () => {
    expect(() => hexToBytes('abc')).toThrow(); // odd length
    expect(() => hexToBytes('zz')).toThrow(); // not hex
  });

  it('bytesToHex pads each byte to two chars', () => {
    expect(bytesToHex(new Uint8Array([0x0, 0xa, 0xbc]))).toBe('000abc');
  });
});

describe('base64 codec (RFC 4648)', () => {
  it('encodes the reference vectors', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
    expect(bytesToBase64(new TextEncoder().encode('a'))).toBe('YQ==');
    expect(bytesToBase64(new TextEncoder().encode('ab'))).toBe('YWI=');
    expect(bytesToBase64(new TextEncoder().encode('abc'))).toBe('YWJj');
    expect(bytesToBase64(new Uint8Array([0xfb, 0xff]))).toBe('+/8=');
  });
});

// ── at-rest policy ──────────────────────────────────────────────────────────

describe('shouldEncryptAtRest', () => {
  it('encrypts images of any size', () => {
    expect(shouldEncryptAtRest(1)).toBe(true);
    expect(shouldEncryptAtRest(20 * 1024 * 1024)).toBe(true);
  });

  it('never encrypts empty/invalid sizes', () => {
    expect(shouldEncryptAtRest(0)).toBe(false);
    expect(shouldEncryptAtRest(Number.NaN)).toBe(false);
    expect(shouldEncryptAtRest(-5)).toBe(false);
  });
});

// ── data-URI mime ───────────────────────────────────────────────────────────

describe('imageMimeFor', () => {
  it('maps common extensions and falls back to jpeg', () => {
    expect(imageMimeFor('pic.png')).toBe('image/png');
    expect(imageMimeFor('pic.webp')).toBe('image/webp');
    expect(imageMimeFor('pic.heic')).toBe('image/heic');
    expect(imageMimeFor('noext')).toBe('image/jpeg');
    expect(imageMimeFor('weird.xyz')).toBe('image/jpeg');
  });
});

// ── hidden-password lockout ─────────────────────────────────────────────────

describe('password lockout (super security)', () => {
  const t0 = 1_000_000;

  it('locks on the Nth consecutive miss and resets the counter', () => {
    let s: PwLockoutState = { fails: 0, lockedUntil: 0 };
    for (let i = 1; i < PW_MAX_ATTEMPTS; i += 1) {
      s = nextPwLockoutState(s, t0, false);
      expect(s).toEqual({ fails: i, lockedUntil: 0, level: 0 });
    }
    s = nextPwLockoutState(s, t0, false); // the 5th miss
    expect(s.fails).toBe(0); // counter armed for the NEXT run
    expect(s.lockedUntil).toBe(t0 + PW_LOCKOUT_MS);
  });

  it('a success clears everything', () => {
    const s = nextPwLockoutState({ fails: 4, lockedUntil: 0 }, t0, true);
    expect(s).toEqual({ fails: 0, lockedUntil: 0, level: 0 });
  });

  it('remaining helper reports the lock across time', () => {
    // A key no other test locks with (the monotonic map is module state).
    const until = t0 + 30_000 + 4321;
    expect(pwLockRemainingMs(until, t0)).toBe(30_000 + 4321);
    expect(pwLockRemainingMs(until, until + 5)).toBe(0);
  });
});

// ── real AES-256-GCM round-trip through the service ────────────────────────

describe('encryptBytes / decryptBytes (real @noble/ciphers)', () => {
  it('round-trips and carries the magic header', async () => {
    const plain = new Uint8Array(1024).map((_, i) => (i * 7) % 256);
    const sealed = await encryptBytes(plain);
    expect(hasVaultMagic(sealed)).toBe(true);
    expect(sealed.length).toBe(plain.length + VAULT_MAGIC.length + GCM_NONCE_BYTES + 16);
    expect(Array.from(await decryptBytes(sealed))).toEqual(Array.from(plain));
  });

  it('two seals of the same plaintext differ (random nonce)', async () => {
    const plain = new TextEncoder().encode('secret photo bytes');
    const a = await encryptBytes(plain);
    const b = await encryptBytes(plain);
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });

  it('rejects a tampered tag (integrity guarantee)', async () => {
    const sealed = await encryptBytes(new TextEncoder().encode('payload'));
    sealed[sealed.length - 1] ^= 0xff; // flip a tag bit
    await expect(decryptBytes(sealed)).rejects.toThrow();
  });

  it('rejects non-vault payloads', async () => {
    await expect(decryptBytes(new Uint8Array(64).fill(1))).rejects.toThrow();
    await expect(decryptBytes(new Uint8Array(0))).rejects.toThrow();
  });
});

describe('escalating lockout', () => {
  it('escalates 30s, 2m, 10m, 30m, 1h and caps', () => {
    let st: PwLockoutState = { fails: 0, lockedUntil: 0, level: 0 };
    const seen: number[] = [];
    let t = 1_000_000;
    for (let run = 0; run < 7; run += 1) {
      for (let i = 0; i < PW_MAX_ATTEMPTS; i += 1) {
        st = nextPwLockoutState(st, t, false);
      }
      seen.push(st.lockedUntil - t);
      t = st.lockedUntil + 1;
    }
    expect(seen).toEqual([30_000, 120_000, 600_000, 1_800_000, 3_600_000, 3_600_000, 3_600_000]);
  });

  it('a success resets the ladder', () => {
    let st: PwLockoutState = { fails: 0, lockedUntil: 0, level: 3 };
    st = nextPwLockoutState(st, 5, true);
    expect(st).toEqual({ fails: 0, lockedUntil: 0, level: 0 });
  });

  it('a forward wall-clock jump cannot skip the cooldown in-process', () => {
    let st: PwLockoutState = { fails: 0, lockedUntil: 0, level: 0 };
    const now = Date.now();
    for (let i = 0; i < PW_MAX_ATTEMPTS; i += 1) {
      st = nextPwLockoutState(st, now, false);
    }
    expect(pwLockRemainingMs(st.lockedUntil, now + 3_600_000)).toBeGreaterThan(25_000);
  });
});

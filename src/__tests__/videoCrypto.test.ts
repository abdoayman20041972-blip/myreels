import { gcm } from '@noble/ciphers/aes.js';
import {
  EngineAborted,
  MRLV_HEADER_BYTES,
  buildHeader,
  chunkCount,
  decryptHeadStream,
  decryptStream,
  encryptStream,
  encryptedSizeFor,
  hasEnoughSpace,
  parseHeader,
  shouldAutoEncrypt,
  verifyAgainstSource,
  type ChunkCipher,
  type ReadableBytes,
  type WritableBytes,
} from '../domain/videoCrypto';

// @noble's AES-GCM has the same semantics as the native one used on device.
const KEY = new Uint8Array(32).map((_, i) => i + 1);
const cipher: ChunkCipher = {
  seal: async (nonce, aad, plain) => gcm(KEY, nonce, aad).encrypt(plain),
  open: async (nonce, aad, sealed) => gcm(KEY, nonce, aad).decrypt(sealed),
};
const PREFIX = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const CHUNK = 1024; // small chunks keep the tests quick (format allows >= 1024)

function readable(bytes: Uint8Array): ReadableBytes {
  return { size: bytes.length, read: async (o, l) => bytes.slice(o, o + l) };
}
function sink(): { w: WritableBytes; out: () => Uint8Array } {
  const parts: Uint8Array[] = [];
  return {
    w: { append: async (b) => void parts.push(b.slice()) },
    out: () => {
      const total = parts.reduce((n, p) => n + p.length, 0);
      const r = new Uint8Array(total);
      let o = 0;
      for (const p of parts) {
        r.set(p, o);
        o += p.length;
      }
      return r;
    },
  };
}
function sample(n: number): Uint8Array {
  return new Uint8Array(n).map((_, i) => (i * 31 + 7) & 255);
}
async function encrypt(plain: Uint8Array): Promise<Uint8Array> {
  const s = sink();
  await encryptStream(readable(plain), s.w, cipher, PREFIX, undefined, CHUNK);
  return s.out();
}
async function decrypt(enc: Uint8Array): Promise<Uint8Array> {
  const s = sink();
  await decryptStream(readable(enc), cipher, async (p) => s.w.append(p));
  return s.out();
}

describe('MRLV format', () => {
  it('header round-trips and rejects junk', () => {
    const h = buildHeader({ chunkSize: CHUNK, plainSize: 5_000_000_000, noncePrefix: PREFIX });
    expect(h).toHaveLength(MRLV_HEADER_BYTES);
    expect(parseHeader(h)).toEqual({
      chunkSize: CHUNK,
      plainSize: 5_000_000_000,
      noncePrefix: PREFIX,
    });
    expect(parseHeader(new Uint8Array(32))).toBeNull();
    expect(parseHeader(h.slice(0, 10))).toBeNull();
  });
  it('sizes are exact', () => {
    expect(chunkCount(0)).toBe(0);
    expect(chunkCount(1)).toBe(1);
    expect(chunkCount(2 * CHUNK, CHUNK)).toBe(2);
    expect(encryptedSizeFor(2 * CHUNK + 1, CHUNK)).toBe(32 + 2 * CHUNK + 1 + 16 * 3);
  });
});

describe('encrypt / decrypt engine', () => {
  it.each([1, CHUNK - 1, CHUNK, CHUNK + 1, 5 * CHUNK + 17])('round-trips %i bytes', async (n) => {
    const plain = sample(n);
    const enc = await encrypt(plain);
    expect(enc).toHaveLength(encryptedSizeFor(n, CHUNK));
    expect(await decrypt(enc)).toEqual(plain);
    await verifyAgainstSource(readable(enc), readable(plain), cipher);
  });

  it('the ciphertext does not contain the plaintext', async () => {
    const plain = new Uint8Array(4 * CHUNK).fill(0x41);
    const enc = await encrypt(plain);
    expect(enc.slice(MRLV_HEADER_BYTES, MRLV_HEADER_BYTES + 64)).not.toEqual(plain.slice(0, 64));
  });

  it('a flipped byte fails (never half-decrypts)', async () => {
    const enc = await encrypt(sample(3 * CHUNK));
    enc[MRLV_HEADER_BYTES + CHUNK + 5] ^= 1;
    await expect(decrypt(enc)).rejects.toThrow();
  });

  it('truncation and trailing bytes are rejected', async () => {
    const enc = await encrypt(sample(3 * CHUNK));
    await expect(decrypt(enc.slice(0, enc.length - 20))).rejects.toThrow(/truncated/);
    const longer = new Uint8Array(enc.length + 1);
    longer.set(enc);
    await expect(decrypt(longer)).rejects.toThrow(/truncated/);
  });

  it('swapped chunks fail the tag check', async () => {
    const plain = sample(3 * CHUNK);
    const enc = await encrypt(plain);
    const stride = CHUNK + 16;
    const a = enc.slice(MRLV_HEADER_BYTES, MRLV_HEADER_BYTES + stride);
    const b = enc.slice(MRLV_HEADER_BYTES + stride, MRLV_HEADER_BYTES + 2 * stride);
    enc.set(b, MRLV_HEADER_BYTES);
    enc.set(a, MRLV_HEADER_BYTES + stride);
    await expect(decrypt(enc)).rejects.toThrow();
  });

  it('verification catches an encrypted file that is not the original', async () => {
    const plain = sample(2 * CHUNK);
    const other = sample(2 * CHUNK);
    other[10] ^= 255;
    const enc = await encrypt(other);
    await expect(verifyAgainstSource(readable(enc), readable(plain), cipher)).rejects.toThrow(
      /differs/,
    );
  });

  it('cancel aborts mid-way and reports progress', async () => {
    const plain = sample(4 * CHUNK);
    let seen = 0;
    const s = sink();
    await expect(
      encryptStream(
        readable(plain),
        s.w,
        cipher,
        PREFIX,
        { onProgress: () => (seen += 1), shouldCancel: () => seen >= 2 },
        CHUNK,
      ),
    ).rejects.toBeInstanceOf(EngineAborted);
    expect(seen).toBe(2);
  });
});

describe('decrypt pipeline', () => {
  it('reads the next chunk while the current one is decrypted and written, order intact', async () => {
    const plain = sample(CHUNK * 4 + 100);
    const enc = await encrypt(plain);
    const log: string[] = [];
    const reader: ReadableBytes = {
      size: enc.length,
      read: async (o, l) => {
        log.push(`read@${o}`);
        return enc.slice(o, o + l);
      },
    };
    const slow: ChunkCipher = {
      seal: cipher.seal,
      open: async (n, a, sealed) => {
        log.push('open');
        await new Promise((r) => setTimeout(r, 5));
        return cipher.open(n, a, sealed);
      },
    };
    const s = sink();
    const progress: number[] = [];
    await decryptStream(reader, slow, async (p) => s.w.append(p), {
      onProgress: (d) => progress.push(d),
    });
    expect(s.out()).toEqual(plain);
    // header read, chunk0 read, then chunk1 read BEFORE the first open
    const firstOpen = log.indexOf('open');
    expect(log.slice(0, firstOpen).filter((e) => e.startsWith('read@')).length).toBeGreaterThanOrEqual(3);
    expect(progress[progress.length - 1]).toBe(plain.length);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });
});

describe('rules', () => {
  it('space check keeps a safety margin', () => {
    const MB = 1024 * 1024;
    expect(hasEnoughSpace(300 * MB, 200 * MB)).toBe(true);
    expect(hasEnoughSpace(220 * MB, 200 * MB)).toBe(false);
    expect(hasEnoughSpace(NaN, 1)).toBe(false);
  });
  it('auto-encrypt only at or under the limit', () => {
    expect(shouldAutoEncrypt(100, 250)).toBe(true);
    expect(shouldAutoEncrypt(251, 250)).toBe(false);
    expect(shouldAutoEncrypt(null, 250)).toBe(false);
  });
});

describe('decryptHeadStream (8.0.0 head-only decrypt)', () => {
  async function head(enc: Uint8Array, maxBytes: number, reads?: number[]): Promise<Uint8Array> {
    const s = sink();
    const src = readable(enc);
    const counted: ReadableBytes = {
      size: src.size,
      read: async (o, l) => {
        reads?.push(o);
        return src.read(o, l);
      },
    };
    await decryptHeadStream(counted, cipher, async (p) => s.w.append(p), maxBytes);
    return s.out();
  }

  it('returns exactly the first whole chunks, equal to the plain prefix', async () => {
    const plain = sample(10 * CHUNK + 100);
    const enc = await encrypt(plain);
    const out = await head(enc, 3 * CHUNK);
    expect(out).toEqual(plain.slice(0, 3 * CHUNK));
    // a partial chunk request rounds UP to whole chunks
    expect(await head(enc, 2 * CHUNK + 1)).toEqual(plain.slice(0, 3 * CHUNK));
    // always at least one chunk
    expect(await head(enc, 1)).toEqual(plain.slice(0, CHUNK));
  });

  it('reads only the header and the head chunks', async () => {
    const enc = await encrypt(sample(10 * CHUNK));
    const reads: number[] = [];
    await head(enc, 2 * CHUNK, reads);
    const chunkOffsets = reads.filter((o) => o >= MRLV_HEADER_BYTES);
    expect(chunkOffsets).toEqual([
      MRLV_HEADER_BYTES,
      MRLV_HEADER_BYTES + (CHUNK + 16),
    ]);
  });

  it('a head covering the whole file equals the full plaintext (last-chunk flag honoured)', async () => {
    const plain = sample(3 * CHUNK + 5);
    const enc = await encrypt(plain);
    expect(await head(enc, 100 * CHUNK)).toEqual(plain);
  });

  it('is the same bytes a full decrypt produces for those chunks', async () => {
    const plain = sample(6 * CHUNK);
    const enc = await encrypt(plain);
    const full = await decrypt(enc);
    expect(await head(enc, 4 * CHUNK)).toEqual(full.slice(0, 4 * CHUNK));
  });

  it('still rejects a truncated file and a tampered head chunk', async () => {
    const enc = await encrypt(sample(5 * CHUNK));
    await expect(head(enc.slice(0, enc.length - 10), 2 * CHUNK)).rejects.toThrow(/truncated/);
    const bad = enc.slice();
    bad[MRLV_HEADER_BYTES + 3] ^= 1;
    await expect(head(bad, 2 * CHUNK)).rejects.toThrow();
  });

  it('does not verify chunks past the head (documented: preview only)', async () => {
    const enc = await encrypt(sample(5 * CHUNK));
    const bad = enc.slice();
    bad[MRLV_HEADER_BYTES + 4 * (CHUNK + 16) + 3] ^= 1; // last chunk
    await expect(head(bad, 2 * CHUNK)).resolves.toHaveLength(2 * CHUNK);
    await expect(decrypt(bad)).rejects.toThrow(); // a full decrypt still catches it
  });

  it('honours cancel between chunks', async () => {
    const enc = await encrypt(sample(5 * CHUNK));
    let calls = 0;
    const s = sink();
    await expect(
      decryptHeadStream(readable(enc), cipher, async (p) => s.w.append(p), 5 * CHUNK, {
        shouldCancel: () => (calls += 1) > 2,
      }),
    ).rejects.toBeInstanceOf(EngineAborted);
  });
});

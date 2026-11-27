/**
 * Prompt 6 — video encryption engine, PURE core (no device APIs).
 *
 * Videos are too big for the image vault's whole-file format, so they use a
 * CHUNKED AES-256-GCM format (`MRLV`): each 1 MiB chunk is sealed on its own,
 * so memory stays at ~2 MiB whatever the file size, and a damaged chunk is
 * detected exactly instead of half-playing.
 *
 *   header (32 bytes)
 *     0..3   magic 'M','R','L','V'
 *     4      version (1)
 *     5..7   reserved (0)
 *     8..11  chunk size, u32 BE
 *     12..15 plaintext size, high u32 BE
 *     16..19 plaintext size, low u32 BE
 *     20..27 random nonce prefix (8 bytes)
 *     28..31 reserved (0)
 *   then ceil(plainSize / chunkSize) sealed chunks, each `plain || 16-byte tag`
 *
 * chunk nonce = prefix(8) || chunk index u32 BE; AAD = header || lastFlag, so a
 * chunk cannot be moved, reordered, or the file silently truncated/extended
 * (the last chunk carries flag 1). The key is the same Keystore-held master
 * key the encrypted photos use.
 */

const MRLV_MAGIC = new Uint8Array([0x4d, 0x52, 0x4c, 0x56]);
const MRLV_VERSION = 1;
export const MRLV_HEADER_BYTES = 32;
const MRLV_CHUNK_BYTES = 1024 * 1024;
export const GCM_TAG_BYTES = 16;
/** Extension of an encrypted video file. */
export const ENCRYPTED_VIDEO_SUFFIX = '.mrlv';
/** Free space that must remain after the operation, besides the file itself. */
export const SPACE_SAFETY_MARGIN_BYTES = 64 * 1024 * 1024;

/** Auto-encrypt limit choices (bytes); default 250 MB. */
export const ENCRYPT_LIMIT_CHOICES_BYTES = [
  100 * 1024 * 1024,
  250 * 1024 * 1024,
  500 * 1024 * 1024,
  1024 * 1024 * 1024,
] as const;
export const DEFAULT_ENCRYPT_LIMIT_BYTES = 250 * 1024 * 1024;

type MrlvHeader = {
  chunkSize: number;
  plainSize: number;
  noncePrefix: Uint8Array;
};

export function chunkCount(plainSize: number, chunkSize: number = MRLV_CHUNK_BYTES): number {
  return plainSize <= 0 ? 0 : Math.ceil(plainSize / chunkSize);
}

/** Exact size of the encrypted file for a given plaintext size. */
export function encryptedSizeFor(plainSize: number, chunkSize: number = MRLV_CHUNK_BYTES): number {
  return MRLV_HEADER_BYTES + plainSize + GCM_TAG_BYTES * chunkCount(plainSize, chunkSize);
}

export function buildHeader(h: MrlvHeader): Uint8Array {
  if (h.noncePrefix.length !== 8) {
    throw new Error('nonce prefix must be 8 bytes');
  }
  const out = new Uint8Array(MRLV_HEADER_BYTES);
  const view = new DataView(out.buffer);
  out.set(MRLV_MAGIC, 0);
  out[4] = MRLV_VERSION;
  view.setUint32(8, h.chunkSize);
  view.setUint32(12, Math.floor(h.plainSize / 0x100000000));
  view.setUint32(16, h.plainSize % 0x100000000);
  out.set(h.noncePrefix, 20);
  return out;
}

/** Parses a header; null when it is not a valid MRLV v1 header. */
export function parseHeader(bytes: Uint8Array): MrlvHeader | null {
  if (bytes.length < MRLV_HEADER_BYTES) {
    return null;
  }
  for (let i = 0; i < MRLV_MAGIC.length; i += 1) {
    if (bytes[i] !== MRLV_MAGIC[i]) {
      return null;
    }
  }
  if (bytes[4] !== MRLV_VERSION) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunkSize = view.getUint32(8);
  const plainSize = view.getUint32(12) * 0x100000000 + view.getUint32(16);
  if (chunkSize < 1024 || chunkSize > 16 * 1024 * 1024 || plainSize <= 0) {
    return null;
  }
  return { chunkSize, plainSize, noncePrefix: bytes.slice(20, 28) };
}

function chunkNonce(prefix: Uint8Array, index: number): Uint8Array {
  const nonce = new Uint8Array(12);
  nonce.set(prefix, 0);
  new DataView(nonce.buffer).setUint32(8, index);
  return nonce;
}

function chunkAad(header: Uint8Array, isLast: boolean): Uint8Array {
  const aad = new Uint8Array(header.length + 1);
  aad.set(header, 0);
  aad[header.length] = isLast ? 1 : 0;
  return aad;
}

/** Space rule: need the file's size (the copy) plus a safety margin free. */
export function hasEnoughSpace(availableBytes: number, neededBytes: number): boolean {
  return (
    Number.isFinite(availableBytes) && availableBytes >= neededBytes + SPACE_SAFETY_MARGIN_BYTES
  );
}

/** Should this private video be auto-encrypted under the limit? */
export function shouldAutoEncrypt(
  sizeBytes: number | null | undefined,
  limitBytes: number,
): boolean {
  return sizeBytes != null && sizeBytes > 0 && sizeBytes <= limitBytes;
}

// ── the engine (adapters injected, so it is testable without a device) ──────

export type ChunkCipher = {
  /** plain -> ciphertext || tag. */
  seal(nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Promise<Uint8Array>;
  /** ciphertext || tag -> plain; throws when the tag does not verify. */
  open(nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Promise<Uint8Array>;
};

export type ReadableBytes = {
  size: number;
  /** Reads up to `length` bytes at `offset` (fewer only at EOF). */
  read(offset: number, length: number): Promise<Uint8Array>;
};

export type WritableBytes = {
  /** Appends bytes at the end. */
  append(bytes: Uint8Array): Promise<void>;
};

export type EngineOptions = {
  onProgress?: (doneBytes: number, totalBytes: number) => void;
  /** Checked between chunks; true aborts with an 'aborted' error. */
  shouldCancel?: () => boolean;
};

export class EngineAborted extends Error {
  constructor() {
    super('aborted');
  }
}

function checkCancel(o?: EngineOptions): void {
  if (o?.shouldCancel?.()) {
    throw new EngineAborted();
  }
}

/** Plain -> encrypted stream. `randomBytes(8)` supplies the nonce prefix. */
export async function encryptStream(
  src: ReadableBytes,
  dst: WritableBytes,
  cipher: ChunkCipher,
  noncePrefix: Uint8Array,
  options?: EngineOptions,
  chunkSize: number = MRLV_CHUNK_BYTES,
): Promise<void> {
  if (src.size <= 0) {
    throw new Error('empty source');
  }
  const header = buildHeader({ chunkSize, plainSize: src.size, noncePrefix });
  await dst.append(header);
  const total = chunkCount(src.size, chunkSize);
  for (let i = 0; i < total; i += 1) {
    checkCancel(options);
    const offset = i * chunkSize;
    const plain = await src.read(offset, Math.min(chunkSize, src.size - offset));
    const expected = Math.min(chunkSize, src.size - offset);
    if (plain.length !== expected) {
      throw new Error('short read from source');
    }
    const sealed = await cipher.seal(
      chunkNonce(noncePrefix, i),
      chunkAad(header, i === total - 1),
      plain,
    );
    await dst.append(sealed);
    options?.onProgress?.(offset + plain.length, src.size);
  }
}

/** Reads and validates the header + total size of an encrypted file. */
async function readEncryptedHeader(
  enc: ReadableBytes,
): Promise<{ raw: Uint8Array; header: MrlvHeader }> {
  const raw = await enc.read(0, MRLV_HEADER_BYTES);
  const header = parseHeader(raw);
  if (!header) {
    throw new Error('not a myreels encrypted video');
  }
  if (enc.size !== encryptedSizeFor(header.plainSize, header.chunkSize)) {
    throw new Error('encrypted video is truncated or has trailing bytes');
  }
  return { raw, header };
}

/** Walks every chunk, handing each decrypted chunk to `sink` (may be a no-op
 *  for a pure integrity check). Throws on any bad tag, chunk or size. */
export async function decryptStream(
  enc: ReadableBytes,
  cipher: ChunkCipher,
  sink: (plain: Uint8Array, index: number) => Promise<void>,
  options?: EngineOptions,
): Promise<number> {
  const { raw, header } = await readEncryptedHeader(enc);
  const total = chunkCount(header.plainSize, header.chunkSize);
  let done = 0;
  const readChunk = (i: number): Promise<Uint8Array> => {
    const plainLen = Math.min(header.chunkSize, header.plainSize - i * header.chunkSize);
    const offset = MRLV_HEADER_BYTES + i * (header.chunkSize + GCM_TAG_BYTES);
    const p = enc.read(offset, plainLen + GCM_TAG_BYTES);
    p.catch(() => {}); // a failure is surfaced where it is awaited
    return p;
  };
  // Pipelined: while chunk i is decrypted, chunk i+1 is already being read
  // and chunk i-1 is being written. Order is preserved (one read and one
  // write in flight at a time), only the waiting overlaps.
  let nextRead: Promise<Uint8Array> | null = total > 0 ? readChunk(0) : null;
  let pendingSink: Promise<void> | null = null;
  let pendingLen = 0;
  const settleSink = async (): Promise<void> => {
    if (pendingSink) {
      const p = pendingSink;
      pendingSink = null;
      await p;
      done += pendingLen;
      options?.onProgress?.(done, header.plainSize);
    }
  };
  try {
    for (let i = 0; i < total; i += 1) {
      checkCancel(options);
      const plainLen = Math.min(header.chunkSize, header.plainSize - i * header.chunkSize);
      const sealedLen = plainLen + GCM_TAG_BYTES;
      const sealed = await (nextRead as Promise<Uint8Array>);
      nextRead = i + 1 < total ? readChunk(i + 1) : null;
      if (sealed.length !== sealedLen) {
        throw new Error('short read from encrypted video');
      }
      const plain = await cipher.open(
        chunkNonce(header.noncePrefix, i),
        chunkAad(raw, i === total - 1),
        sealed,
      );
      if (plain.length !== plainLen) {
        throw new Error('decrypted chunk has the wrong length');
      }
      await settleSink();
      pendingSink = sink(plain, i);
      pendingSink.catch(() => {});
      pendingLen = plain.length;
    }
    await settleSink();
  } finally {
    // never leave a write running behind a failure/cancel (the caller closes
    // the handles right after we return)
    if (pendingSink) {
      await (pendingSink as Promise<void>).catch(() => {});
    }
    if (nextRead) {
      await (nextRead as Promise<Uint8Array>).catch(() => {});
    }
  }
  return header.plainSize;
}

/**
 * 8.0.0 — decrypts only the FIRST chunks (at least one, enough to cover
 * `maxPlainBytes`) and hands them to `sink`; returns the plain bytes handed
 * over. Reads the header and checks the total size exactly like a full
 * decrypt, opens each chunk with the SAME nonce and AAD (only the final chunk
 * carries the "last" flag), so it needs no format change and writes nothing
 * itself. Chunks past the head are not read, so they are NOT verified: use it
 * only for best-effort previews (thumbnails), never for integrity or export.
 */
export async function decryptHeadStream(
  enc: ReadableBytes,
  cipher: ChunkCipher,
  sink: (plain: Uint8Array, index: number) => Promise<void>,
  maxPlainBytes: number,
  options?: EngineOptions,
): Promise<number> {
  const { raw, header } = await readEncryptedHeader(enc);
  const total = chunkCount(header.plainSize, header.chunkSize);
  const wanted = Math.min(total, Math.max(1, Math.ceil(maxPlainBytes / header.chunkSize)));
  let written = 0;
  for (let i = 0; i < wanted; i += 1) {
    checkCancel(options);
    const plainLen = Math.min(header.chunkSize, header.plainSize - i * header.chunkSize);
    const offset = MRLV_HEADER_BYTES + i * (header.chunkSize + GCM_TAG_BYTES);
    const sealed = await enc.read(offset, plainLen + GCM_TAG_BYTES);
    if (sealed.length !== plainLen + GCM_TAG_BYTES) {
      throw new Error('short read from encrypted video');
    }
    const plain = await cipher.open(
      chunkNonce(header.noncePrefix, i),
      chunkAad(raw, i === total - 1),
      sealed,
    );
    if (plain.length !== plainLen) {
      throw new Error('decrypted chunk has the wrong length');
    }
    await sink(plain, i);
    written += plain.length;
  }
  return written;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** Proves the encrypted file opens AND equals the original byte for byte. */
export async function verifyAgainstSource(
  enc: ReadableBytes,
  src: ReadableBytes,
  cipher: ChunkCipher,
  options?: EngineOptions,
): Promise<void> {
  const { header } = await readEncryptedHeader(enc);
  if (header.plainSize !== src.size) {
    throw new Error('verification failed: size differs from the original');
  }
  await decryptStream(
    enc,
    cipher,
    async (plain, index) => {
      const original = await src.read(index * header.chunkSize, plain.length);
      if (!bytesEqual(plain, original)) {
        throw new Error('verification failed: content differs from the original');
      }
    },
    options,
  );
}

/**
 * v5.5 — a byte-budgeted LRU for decrypted data URIs, PURE structure.
 *
 * The vault grid decrypts the same thumbnails over and over while the user
 * scrolls, and the fullscreen viewer re-decrypts the photo on every open —
 * each miss costs a full file read + AES-GCM + base64. A budgeted LRU keeps
 * the hot entries in memory (JS strings, never disk) and drops everything
 * else. The budget is counted in string characters, which for base64 data
 * URIs is a faithful byte approximation.
 *
 * Deterministic and side-effect free, so it is unit-testable like the rest
 * of domain/.
 */

export class ByteBudgetLru {
  private readonly maxBytes: number;
  /** Map iteration order = insertion order = LRU first, MRU last. */
  private readonly map = new Map<string, string>();

  constructor(maxBytes: number) {
    this.maxBytes = Math.max(1, Math.floor(maxBytes));
  }

  get size(): number {
    return this.map.size;
  }

  get bytes(): number {
    let total = 0;
    for (const value of this.map.values()) {
      total += value.length;
    }
    return total;
  }

  /** The cached value (refreshed to most-recently-used), or null on a miss. */
  get(uri: string): string | null {
    const hit = this.map.get(uri);
    if (hit === undefined) {
      return null;
    }
    this.map.delete(uri);
    this.map.set(uri, hit); // re-insert at the end = most recently used
    return hit;
  }

  /**
   * Inserts (or refreshes) an entry, then evicts least-recently-used entries
   * until the budget holds. An entry larger than the whole budget replaces
   * everything and sits alone — still better than an endless miss cycle.
   */
  put(uri: string, value: string): void {
    this.map.delete(uri);
    this.map.set(uri, value);
    while (this.bytes > this.maxBytes && this.map.size > 1) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.map.delete(oldest);
    }
  }

  /** Drops one entry (a deleted vault file must not stay decrypted in memory). */
  delete(uri: string): void {
    this.map.delete(uri);
  }

  clear(): void {
    this.map.clear();
  }

  /** The uris from least- to most-recently used (diagnostics + tests). */
  lruOrder(): string[] {
    return [...this.map.keys()];
  }
}

/** v6.2 — photos bigger than this (bytes of PLAINTEXT) get downsampled to
 * the target width before display. Below it the file is shown as-is: small
 * images decode to small bitmaps anyway, and forcing them through the
 * manipulator would re-encode (quality loss) or even upscale them. */
export const DOWNSAMPLE_THRESHOLD_BYTES = 700 * 1024;

/** True when the decrypted photo is big enough to be worth a resize pass. */
export function shouldDownsample(plainSizeBytes: number): boolean {
  return plainSizeBytes > DOWNSAMPLE_THRESHOLD_BYTES;
}

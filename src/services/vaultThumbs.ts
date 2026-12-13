import { File } from 'expo-file-system';
import { THUMB_WIDTH_PX } from '../domain/vaultCrypto';
import type { VaultEntry } from './mediaVault';
import { decryptToDisplayUri, thumbUriFor, writeEncryptedThumbInto } from './vaultCrypto';
import { appendErrorLog } from '../ui/errorLog';

/**
 * 8.2.0 — the «الصور الخاصة» grid's two speed fixes, both about the
 * thumbnails rather than the photos themselves:
 *
 * 1. A CONCURRENCY LIMIT. Every grid cell used to start its own decrypt the
 *    moment it mounted, so a fast scroll fired 15-30 AES-GCM decrypts at
 *    once (each one reads a whole file into JS memory and base64s it). Two
 *    slots is what the screen can actually keep up with; the viewer's own
 *    prefetch is serialized for the same reason.
 *
 * 2. A BOUNDED BACKFILL of missing `.thumb.mrlc` siblings. The thumbnail is
 *    written best-effort at import, so entries imported before v4.2 — or
 *    whose render failed — have none, and the cell then falls back to
 *    decrypting the FULL photo and resizing it: seconds per photo, and the
 *    real reason the screen feels slow. A few entries per visit, sequentially,
 *    so the queue never starves the cells the user is looking at.
 */

/** How many decrypts may run at once (grid thumbs + backfill together). */
export const THUMB_CONCURRENCY = 2;

/** Default number of missing thumbnails one screen visit will build. */
export const THUMB_BACKFILL_LIMIT = 10;

let active = 0;
const waiting: (() => void)[] = [];

/** Runs `task` when a slot is free. The releaser hands its slot over, so the
 *  count can never drift above THUMB_CONCURRENCY. */
export async function withThumbSlot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= THUMB_CONCURRENCY) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    active += 1;
  }
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) {
      next(); // hand the slot over; `active` stays as it is
    } else {
      active -= 1;
    }
  }
}

/** True when the entry already has its encrypted thumbnail sibling. */
export function hasVaultThumb(entryUri: string): boolean {
  try {
    return new File(thumbUriFor(entryUri)).exists;
  } catch {
    return false;
  }
}

/**
 * Builds up to `limit` missing thumbnails, one at a time, and returns how
 * many were created. Plaintext entries are skipped (they display straight
 * from the file, so a thumbnail would save nothing). Never throws: a failed
 * entry is logged and simply keeps its full-photo fallback.
 */
export async function backfillVaultThumbs(
  entries: readonly VaultEntry[],
  limit: number = THUMB_BACKFILL_LIMIT,
): Promise<number> {
  if (limit <= 0) {
    return 0;
  }
  let attempted = 0;
  let made = 0;
  for (const entry of entries) {
    if (attempted >= limit) {
      break;
    }
    if (!entry.encrypted || hasVaultThumb(entry.uri)) {
      continue;
    }
    attempted += 1;
    try {
      // The display render is the small decrypted JPEG; sealing THAT gives a
      // thumbnail without ever writing plaintext into the vault directory.
      const displayUri = await withThumbSlot(() =>
        decryptToDisplayUri(entry.uri, THUMB_WIDTH_PX),
      );
      const slash = entry.uri.lastIndexOf('/');
      const ok = await withThumbSlot(() =>
        writeEncryptedThumbInto(displayUri, entry.uri.slice(0, slash), entry.uri.slice(slash + 1)),
      );
      if (ok) {
        made += 1;
      }
    } catch (error) {
      appendErrorLog({
        message: `[vaultThumbs] backfill failed: ${(error as Error).message}`,
        at: Date.now(),
      });
    }
  }
  return made;
}

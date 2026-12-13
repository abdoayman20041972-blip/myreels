import * as Crypto from 'expo-crypto';
import * as LegacyFS from 'expo-file-system/legacy';
import { toError } from '../domain/toError';
import {
  buildDuplicateGroups,
  candidateGroups,
  samplePositions,
  type DuplicateGroup,
} from '../domain/duplicates';
import { useLibraryStore } from '../state/libraryStore';
import type { VideoRow } from '../data/types';
import { ensureVideoSizes } from './videoSizes';
import { appendErrorLog } from '../ui/errorLog';

/** Fingerprint = SHA-256 of three small samples (start, middle, end). Never
 *  reads the whole file. Returns null when the file cannot be read. */
async function fingerprint(v: VideoRow): Promise<string | null> {
  const size = v.size_bytes ?? 0;
  const parts: string[] = [];
  for (const { position, length } of samplePositions(size)) {
    parts.push(
      await LegacyFS.readAsStringAsync(v.uri, {
        encoding: LegacyFS.EncodingType.Base64,
        position,
        length,
      }),
    );
  }
  if (parts.length === 0) {
    return null;
  }
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, parts.join('|'));
}

export type ScanProgress = { done: number; total: number };
export type ScanHandle = { cancel: () => void };

/**
 * Background duplicate scan. Compares size + duration + resolution first
 * (free), then fingerprints only the videos that still collide. Stoppable;
 * reports progress; a failing file is skipped, never fatal.
 */
export function startDuplicateScan(
  onProgress: (p: ScanProgress) => void,
  onDone: (groups: DuplicateGroup[], cancelled: boolean, unreadable: number) => void,
): ScanHandle {
  let cancelled = false;
  void (async () => {
    try {
      await ensureVideoSizes();
      const candidates = candidateGroups(useLibraryStore.getState().videos.values());
      const total = candidates.reduce((n, g) => n + g.length, 0);
      const prints = new Map<string, string>();
      // 8.2.0 — files the scan could not read (a broken content:// address, a
      // file the provider refuses): they are NOT compared, so "no duplicates"
      // must never be claimed silently on their behalf.
      let unreadable = 0;
      let done = 0;
      onProgress({ done, total });
      for (const group of candidates) {
        for (const v of group) {
          if (cancelled) {
            onDone(buildDuplicateGroups(candidates, prints), true, unreadable);
            return;
          }
          try {
            const fp = await fingerprint(v);
            if (fp) {
              prints.set(v.id, fp);
            }
          } catch {
            // unreadable file: it simply is not compared (counted, so the
            // screen can say so instead of reporting a clean result)
            unreadable += 1;
          }
          done += 1;
          onProgress({ done, total });
        }
      }
      onDone(buildDuplicateGroups(candidates, prints), false, unreadable);
    } catch (error) {
      const err = toError(error);
      appendErrorLog({ message: `[duplicateScan] ${err.message}`, stack: err.stack, at: Date.now() });
      onDone([], cancelled, 0);
    }
  })();
  return {
    cancel: () => {
      cancelled = true;
    },
  };
}

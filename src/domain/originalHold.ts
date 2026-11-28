/**
 * Safety net for encrypt/decrypt: the file a conversion REPLACES is not
 * deleted, it is parked in the app-private hold folder for a retention
 * period. A sweep later either deletes it (the converted file is alive and
 * the retention passed), or RESTORES it (the row's current file vanished).
 * Pure logic; the file plumbing is services/originalHold.
 */

/** 8.0.0 — 24 h (was 7 days). Only the time gate: a held file is still deleted
 *  solely after the deferred pass PROVES the converted file holds the same
 *  video (verifyEncryptedMatchesPlain); an unproven or row-less one is kept. */
export const HOLD_RETENTION_MS = 24 * 60 * 60 * 1000;
const SEP = '__';

export type HeldName = { videoId: string; heldAt: number; filename: string };

/** The id as it appears inside a held file name. */
export function heldIdFor(videoId: string): string {
  // Non-lossy (8.0.0): every other character becomes ~<hex code point>~, so two
  // different ids can never share a held name and no "__" can appear in it.
  return Array.from(videoId)
    .map((ch) => (/[A-Za-z0-9-]/.test(ch) ? ch : `~${ch.codePointAt(0)!.toString(16)}~`))
    .join('');
}

/** The original id behind a held-name id (old-format names decode to themselves). */
export function decodeHeldId(heldId: string): string {
  return heldId.replace(/~([0-9a-f]+)~/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

export function heldFileName(videoId: string, heldAt: number, filename: string): string {
  const safeId = heldIdFor(videoId);
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, '_');
  return `${safeId}${SEP}${heldAt}${SEP}${safeName}`;
}

export function parseHeldName(name: string): HeldName | null {
  const m = /^(.+?)__(\d{10,})__(.+)$/.exec(name);
  if (!m) {
    return null;
  }
  return { videoId: m[1] as string, heldAt: Number(m[2]), filename: m[3] as string };
}

export type HoldDecision = 'keep' | 'delete' | 'restore';

export function decideHeld(input: {
  now: number;
  heldAt: number;
  /** The library row of the held file's video, or null when none exists. */
  row: { currentFileExists: boolean } | null;
  /** 8.0.0 — the video sits in the in-app trash (the user deleted it). A
   *  missing current file is then NOT a loss: never bring it back. */
  trashed?: boolean;
  retentionMs?: number;
}): HoldDecision {
  const retention = input.retentionMs ?? HOLD_RETENTION_MS;
  if (input.trashed) {
    return 'keep'; // discarded by the delete / trash purge, never restored
  }
  if (input.row && !input.row.currentFileExists) {
    return 'restore'; // the converted file is gone: the held one is all that is left
  }
  return input.now - input.heldAt >= retention ? 'delete' : 'keep';
}

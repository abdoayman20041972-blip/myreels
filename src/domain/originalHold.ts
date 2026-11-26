/**
 * Safety net for encrypt/decrypt: the file a conversion REPLACES is not
 * deleted, it is parked in the app-private hold folder for a retention
 * period. A sweep later either deletes it (the converted file is alive and
 * the retention passed), or RESTORES it (the row's current file vanished).
 * Pure logic; the file plumbing is services/originalHold.
 */

export const HOLD_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const SEP = '__';

export type HeldName = { videoId: string; heldAt: number; filename: string };

export function heldFileName(videoId: string, heldAt: number, filename: string): string {
  const safeId = videoId.replace(/[^A-Za-z0-9-]/g, '-');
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
  retentionMs?: number;
}): HoldDecision {
  const retention = input.retentionMs ?? HOLD_RETENTION_MS;
  if (input.row && !input.row.currentFileExists) {
    return 'restore'; // the converted file is gone: the held one is all that is left
  }
  return input.now - input.heldAt >= retention ? 'delete' : 'keep';
}

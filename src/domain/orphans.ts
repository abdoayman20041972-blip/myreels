/**
 * v3.3 — orphan private-file detection (PURE logic).
 *
 * A private area should only ever hold files a DB row references. Crashed
 * operations can still leave strays behind (a hide rolled back between copy
 * and cleanup, a download whose row insert died, a journal recovery that
 * deleted its rows but not its temp copies). Strays waste storage forever —
 * nothing in the app can ever reach them again.
 *
 * A listed file is an orphan when NO row references its uri AND it is not
 * "fresh": an age we cannot read, or a file written inside the grace window,
 * may belong to an operation whose row is being written right now — never
 * touched.
 */

/** Never touch files written this recently. */
export const ORPHAN_GRACE_MS = 60_000;

export type ListedPrivateFile = {
  uri: string;
  /** Age in ms, or null when the mtime is unreadable (treated as fresh). */
  ageMs: number | null;
};

export function findOrphanPrivateFiles(
  listed: readonly ListedPrivateFile[],
  referencedUris: ReadonlySet<string>,
): string[] {
  const orphans: string[] = [];
  for (const file of listed) {
    if (referencedUris.has(file.uri)) {
      continue;
    }
    if (file.ageMs == null || file.ageMs < ORPHAN_GRACE_MS) {
      continue;
    }
    orphans.push(file.uri);
  }
  return orphans;
}

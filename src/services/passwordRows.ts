import { openDatabase } from '../data/db';
import { getSetting, setSetting } from '../data/settingsRepo';
import { needsRehash } from '../domain/kdfPolicy';
import { appendErrorLog } from '../ui/errorLog';
import { desiredIterations } from './kdfCost';
import { constantTimeEqual, hashPasswordLegacy, newSalt, runKdf } from './hiddenFolder';

/**
 * 8.0.0 — password rows (hidden-folder password, app-lock password, decoy
 * password) with a device-measured PBKDF2 round count and a SAFE migration.
 *
 * Row formats (all keep verifying forever):
 *   legacy  : plain hex SHA-256("<salt>:<pw>")          (v2.1)
 *   v2      : `v2$<rounds>$<salt>$<hex>`                (PBKDF2-SHA256)
 *
 * Verifying never writes anything and never costs more than ONE grind at the
 * row's own count. A row that should change (legacy, or a count far from what
 * this phone can afford) is rewritten AFTER a successful verify, in the
 * background, by `upgradeRowInBackground`:
 *   1. grind the new row (outside the lock, the UI is not waiting),
 *   2. under the row lock: the stored row must still be the one we verified,
 *   3. write the new row, READ IT BACK, verify it against the same password,
 *   4. any failure puts the old row back (it was valid all along).
 * The old row is never removed before the new one is proven.
 */

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export type PasswordRow = { salt: string; hash: string };

export type PasswordVerify = {
  ok: boolean;
  /** Set only when ok and the row should change. Grinds the replacement row. */
  rehashLater?: () => Promise<PasswordRow | null>;
};

/** Is `hash` a row this module can verify? */
function parseV2(hash: string): { rounds: number; salt: string } | null {
  const parts = hash.split('$');
  if (parts[0] !== 'v2' || parts.length !== 4) {
    return null;
  }
  const rounds = Number(parts[1]);
  if (!Number.isInteger(rounds) || rounds <= 0) {
    return null;
  }
  return { rounds, salt: parts[2] };
}

/** The plain check of one row (no migration side effects). */
async function checkRow(pw: string, salt: string, hash: string): Promise<boolean> {
  const v2 = parseV2(hash);
  if (hash.startsWith('v2$')) {
    if (!v2) {
      return false;
    }
    const digest = await runKdf(pw, v2.salt, v2.rounds);
    return constantTimeEqual(`v2$${v2.rounds}$${v2.salt}$${toHex(digest)}`, hash);
  }
  return constantTimeEqual(await hashPasswordLegacy(pw, salt), hash);
}

async function grindRow(pw: string, salt: string, rounds: number): Promise<PasswordRow> {
  const digest = await runKdf(pw, salt, rounds);
  return { salt, hash: `v2$${rounds}$${salt}$${toHex(digest)}` };
}

/** A NEW row (set / change flows) at this phone's round count. */
export async function hashPasswordRow(pw: string, salt?: string): Promise<PasswordRow> {
  const s = salt ?? (await newSalt());
  return grindRow(pw, s, await desiredIterations());
}

/** Verifies against any row format. One grind at the row's own count. */
export async function verifyPasswordRow(
  pw: string,
  salt: string,
  hash: string,
): Promise<PasswordVerify> {
  if (!(await checkRow(pw, salt, hash))) {
    return { ok: false };
  }
  const v2 = parseV2(hash);
  return {
    ok: true,
    rehashLater: async () => {
      const desired = await desiredIterations();
      if (v2 && !needsRehash(v2.rounds, desired)) {
        return null; // already fine
      }
      return grindRow(pw, v2 ? v2.salt : salt, desired);
    },
  };
}

// ── one lock for every password-row write (set, clear, migrate) ─────────────
let lockTail: Promise<void> = Promise.resolve();

export function withPasswordRowLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lockTail.then(fn, fn);
  lockTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export type RowTarget = {
  /** The settings key that holds the row's hash. */
  key: string;
  /** The row's CURRENT hash as the app holds it (null when none). */
  current: () => Promise<string | null> | string | null;
  /** Called with the new hash once it is written and proven. */
  apply: (row: PasswordRow) => void | Promise<void>;
};

const failedKeys = new Set<string>();

/**
 * Persists a proven replacement for a row that just verified. Never throws.
 * Returns true when the row was replaced.
 */
export async function upgradeRowInBackground(
  result: PasswordVerify,
  pw: string,
  salt: string,
  oldHash: string,
  target: RowTarget,
): Promise<boolean> {
  if (!result.ok || !result.rehashLater || failedKeys.has(target.key)) {
    return false;
  }
  try {
    const row = await result.rehashLater();
    if (!row || row.hash === oldHash) {
      return false;
    }
    return await withPasswordRowLock(async () => {
      if ((await target.current()) !== oldHash) {
        return false; // the password was changed or cleared meanwhile
      }
      const db = await openDatabase();
      if ((await getSetting(db, target.key)) !== oldHash) {
        return false;
      }
      let wrote = false;
      try {
        await setSetting(db, target.key, row.hash);
        wrote = true;
        const back = await getSetting(db, target.key);
        if (back !== row.hash || !(await checkRow(pw, row.salt, row.hash))) {
          throw new Error('the new row did not read back or did not verify');
        }
      } catch (error) {
        if (wrote) {
          await setSetting(db, target.key, oldHash); // the old row was valid all along
        }
        failedKeys.add(target.key);
        appendErrorLog({
          message: `[passwordRows] kept the old row (${target.key}): ${(error as Error).message}`,
          at: Date.now(),
        });
        return false;
      }
      await target.apply(row);
      return true;
    });
  } catch (error) {
    failedKeys.add(target.key);
    appendErrorLog({
      message: `[passwordRows] migration skipped (${target.key}): ${(error as Error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

export function resetPasswordRowsForTests(): void {
  failedKeys.clear();
  lockTail = Promise.resolve();
}

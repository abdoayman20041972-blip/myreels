import { openDatabase } from '../data/db';
import { getSetting, setSetting } from '../data/settingsRepo';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { needsRehash } from '../domain/kdfPolicy';
import { appendErrorLog } from '../ui/errorLog';
import { getPepper, PepperUnavailableError } from './appPin';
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

type ParsedRow = { kind: 'v2' | 'v3'; rounds: number; salt: string };

/** Parses a v2/v3 row; null when it is malformed. Legacy rows are not v2/v3. */
function parseRow(hash: string): ParsedRow | null {
  const parts = hash.split('$');
  if ((parts[0] !== 'v2' && parts[0] !== 'v3') || parts.length !== 4) {
    return null;
  }
  const rounds = Number(parts[1]);
  if (!Number.isInteger(rounds) || rounds <= 0) {
    return null;
  }
  return { kind: parts[0], rounds, salt: parts[2] };
}

/** v3 digest: HMAC-SHA256(key = the Keystore pepper, data = PBKDF2 output). */
function pepperDigest(pepper: string, kdfOut: Uint8Array): string {
  return toHex(hmac(sha256, new TextEncoder().encode(pepper), kdfOut));
}

/** The plain check of one row (no migration side effects). A v3 row whose
 *  pepper cannot be read throws PepperUnavailableError: that is "cannot say",
 *  never "wrong password". */
async function checkRow(pw: string, salt: string, hash: string): Promise<boolean> {
  if (hash.startsWith('v2$') || hash.startsWith('v3$')) {
    const row = parseRow(hash);
    if (!row) {
      return false;
    }
    if (row.kind === 'v3') {
      const pepper = await getPepper();
      if (!pepper) {
        throw new PepperUnavailableError();
      }
      const kdfOut = await runKdf(pw, row.salt, row.rounds);
      return constantTimeEqual(
        `v3$${row.rounds}$${row.salt}$${pepperDigest(pepper, kdfOut)}`,
        hash,
      );
    }
    const digest = await runKdf(pw, row.salt, row.rounds);
    return constantTimeEqual(`v2$${row.rounds}$${row.salt}$${toHex(digest)}`, hash);
  }
  return constantTimeEqual(await hashPasswordLegacy(pw, salt), hash);
}

/** Grinds a row: v3 (pepper-bound) when a pepper is given, else v2. */
async function grindRow(
  pw: string,
  salt: string,
  rounds: number,
  pepper: string | null,
): Promise<PasswordRow> {
  const kdfOut = await runKdf(pw, salt, rounds);
  return pepper
    ? { salt, hash: `v3$${rounds}$${salt}$${pepperDigest(pepper, kdfOut)}` }
    : { salt, hash: `v2$${rounds}$${salt}$${toHex(kdfOut)}` };
}

/** A NEW row (set / change flows): pepper-bound when the Keystore answers. */
export async function hashPasswordRow(pw: string, salt?: string): Promise<PasswordRow> {
  const s = salt ?? (await newSalt());
  return grindRow(pw, s, await desiredIterations(), await getPepper());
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
  const row = parseRow(hash);
  return {
    ok: true,
    rehashLater: async () => {
      const desired = await desiredIterations();
      const pepper = await getPepper(); // null: the Keystore is not answering, stay as is
      const rowSalt = row ? row.salt : salt;
      if (row?.kind === 'v3') {
        return needsRehash(row.rounds, desired) && pepper
          ? grindRow(pw, rowSalt, desired, pepper)
          : null;
      }
      // legacy or v2: move to v3 when the pepper is there; otherwise only fix the count
      if (pepper) {
        return grindRow(
          pw,
          rowSalt,
          row && !needsRehash(row.rounds, desired) ? row.rounds : desired,
          pepper,
        );
      }
      if (row && !needsRehash(row.rounds, desired)) {
        return null;
      }
      return grindRow(pw, rowSalt, desired, null);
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

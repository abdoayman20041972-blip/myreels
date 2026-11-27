import { openDatabase } from '../data/db';
import { getSetting, setSetting } from '../data/settingsRepo';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { KDF_BUDGET_MS, needsRehash } from '../domain/kdfPolicy';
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
async function checkRow(
  pw: string,
  salt: string,
  hash: string,
  timing?: { kdfMs: number },
): Promise<boolean> {
  const grind = async (s: string, rounds: number): Promise<Uint8Array> => {
    const t0 = Date.now();
    const out = await runKdf(pw, s, rounds);
    if (timing) {
      timing.kdfMs = Date.now() - t0;
    }
    return out;
  };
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
      const kdfOut = await grind(row.salt, row.rounds);
      return constantTimeEqual(
        `v3$${row.rounds}$${row.salt}$${pepperDigest(pepper, kdfOut)}`,
        hash,
      );
    }
    const digest = await grind(row.salt, row.rounds);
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

/** Round count + kind of a stored row (null for legacy or malformed rows). */
export function rowInfo(hash: string): { kind: 'v2' | 'v3'; rounds: number } | null {
  const row = parseRow(hash);
  return row ? { kind: row.kind, rounds: row.rounds } : null;
}

/** A row of an EXACT round count (decoy and dummy rows follow the real row). */
export async function hashPasswordRowAt(
  pw: string,
  rounds: number,
  pepperBound: boolean,
  salt?: string,
): Promise<PasswordRow> {
  const s = salt ?? (await newSalt());
  return grindRow(pw, s, rounds, pepperBound ? await getPepper() : null);
}

/**
 * Which count a verified row should have. A probe is a noisy measurement, so
 * it may RAISE a row freely (a stronger row is safe: it only costs time that
 * the fastest of several probe runs says is affordable) but it may only LOWER
 * a row that really was too slow to verify: the actual verify took longer
 * than the whole budget. A busy moment during the probe can never weaken a
 * strong row.
 */
function targetRounds(rounds: number, desired: number, verifyMs: number): number {
  if (rounds < desired * 0.8) {
    return desired;
  }
  if (rounds > desired * 1.5 && verifyMs > KDF_BUDGET_MS) {
    return desired;
  }
  return rounds;
}

/** Verifies against any row format. One grind at the row's own count. */
export async function verifyPasswordRow(
  pw: string,
  salt: string,
  hash: string,
  opts: { followRounds?: number } = {},
): Promise<PasswordVerify> {
  // Only the PBKDF2 grind is timed: a slow Keystore read (getPepper) says
  // nothing about the KDF cost and must not make a row look too heavy.
  const timing = { kdfMs: 0 };
  if (!(await checkRow(pw, salt, hash, timing))) {
    return { ok: false };
  }
  const verifyMs = timing.kdfMs;
  const row = parseRow(hash);
  return {
    ok: true,
    rehashLater: async () => {
      const desired = await desiredIterations();
      const pepper = await getPepper(); // null: the Keystore is not answering, stay as is
      const rowSalt = row ? row.salt : salt;
      // A decoy row FOLLOWS the real row's count (same unlock time with and
      // without a decoy); everything else uses the device-measured rule.
      const rounds =
        opts.followRounds !== undefined
          ? opts.followRounds
          : row
            ? targetRounds(row.rounds, desired, verifyMs)
            : desired;
      if (row?.kind === 'v3') {
        return rounds !== row.rounds && pepper ? grindRow(pw, rowSalt, rounds, pepper) : null;
      }
      // legacy or v2: move to v3 when the pepper is there; otherwise only fix the count
      if (pepper) {
        return grindRow(pw, rowSalt, rounds, pepper);
      }
      return row && rounds === row.rounds ? null : grindRow(pw, rowSalt, rounds, null);
    },
  };
}

// ── one lock for every password-row write (set, clear, migrate) ─────────────
// RULE: never call a locked function from inside a locked body. The lock is a
// plain promise queue (not re-entrant): a nested call would wait for itself
// forever. Locked bodies only touch the DB, the store and checkRow/getPepper.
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
  /** Called when the DB may hold a row that is not the one the app uses. */
  onProblem?: (message: string) => void;
};

const failedKeys = new Set<string>();
/** Old rows that could not be written back yet (key -> the valid old hash). */
// Kept in memory only, on purpose: it exists because a DB write just failed, so
// persisting it through the same DB would fail the same way. After a restart the
// DB would hold the unproven new row; this session-only record is therefore the
// last line of defense, and the CRITICAL log is what surfaces it.
const pendingRestore = new Map<string, string>();
const RESTORE_RETRY_PAUSE_MS = 50;

type Db = Awaited<ReturnType<typeof openDatabase>>;

/** Puts the old row back: one write, one retry. */
async function restoreOld(db: Db, key: string, oldHash: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await setSetting(db, key, oldHash);
      if ((await getSetting(db, key)) === oldHash) {
        return true;
      }
    } catch {
      // retry once below
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, RESTORE_RETRY_PAUSE_MS));
    }
  }
  return false;
}

/** A later verify retries a restore that failed earlier in this session. */
async function retryPendingRestore(target: RowTarget): Promise<void> {
  const old = pendingRestore.get(target.key);
  if (old === undefined) {
    return;
  }
  await withPasswordRowLock(async () => {
    if ((await target.current()) !== old) {
      pendingRestore.delete(target.key); // the password changed since: nothing to restore
      return;
    }
    try {
      const db = await openDatabase();
      if ((await getSetting(db, target.key)) === old || (await restoreOld(db, target.key, old))) {
        pendingRestore.delete(target.key);
      }
    } catch {
      // stays pending
    }
  });
}

function problem(target: RowTarget, message: string): void {
  appendErrorLog({ message: `[passwordRows] ${message} (${target.key})`, at: Date.now() });
  target.onProblem?.(message);
}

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
  try {
    await retryPendingRestore(target);
  } catch {
    // best effort
  }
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
        failedKeys.add(target.key);
        if (!wrote) {
          problem(target, `kept the old row: ${(error as Error).message}`);
          return false;
        }
        if (await restoreOld(db, target.key, oldHash)) {
          problem(target, `kept the old row: ${(error as Error).message}`);
          return false;
        }
        // The old row could not be written back. Keep the new row ONLY if it is
        // really stored and proves the same password; otherwise the DB holds a
        // row nobody can verify: say so loudly and keep retrying the restore.
        let usable = false;
        try {
          usable =
            (await getSetting(db, target.key)) === row.hash &&
            (await checkRow(pw, row.salt, row.hash));
        } catch {
          usable = false;
        }
        if (usable) {
          problem(
            target,
            'the old row could not be restored; the new row proves the same password and is kept',
          );
          await target.apply(row);
          return true;
        }
        pendingRestore.set(target.key, oldHash);
        problem(
          target,
          'CRITICAL: the old row could not be restored and the new row is not proven; this session still uses the old row',
        );
        return false;
      }
      await target.apply(row);
      return true;
    });
  } catch (error) {
    failedKeys.add(target.key);
    problem(target, `migration skipped: ${(error as Error).message}`);
    return false;
  }
}

export function resetPasswordRowsForTests(): void {
  failedKeys.clear();
  pendingRestore.clear();
  lockTail = Promise.resolve();
}

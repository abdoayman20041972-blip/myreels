/**
 * 8.3.4 — the always-visible «النسخ الداخلية القديمة» entry in the storage
 * screen: what the app can HONESTLY say about the internal originals a
 * copy-all migration kept. PURE.
 *
 * Three facts go in:
 *  - what the ledger read answered (ok / empty / unreadable) — an unreadable
 *    record is never reported as «zero»;
 *  - the last recorded migration state (mode, status, movedCount);
 *  - how many videos still look like migration candidates right now.
 *
 * The state is only a description of what is recorded. `mode` and `status`
 * alone are NOT evidence that a cleanup already ran, and NOT evidence that a
 * transfer succeeded: a copy-all run whose ledger write never landed looks
 * exactly like a cleaned one from those two fields, so that case is reported
 * as unconfirmed instead of being explained away.
 *
 * Nothing here enables the destructive action: full per-video proof (identity
 * of both copies, streamed authenticated comparison of the whole file) is a
 * separate stage, so `actionEnabled` is false for every state in this batch.
 */
/** The only thing this module needs from a ledger row. */
export type CleanupLedgerRow = { bytes: number };

/** The shape `readMigrationLedger` answers with (structural, no service import). */
export type CleanupLedgerRead =
  | { status: 'ok'; entries: readonly CleanupLedgerRow[]; dropped: number }
  | { status: 'empty' }
  | { status: 'unreadable'; reason: 'corrupt' | 'shape' | 'db' };

/** The migration facts the entry is allowed to describe. */
export type CleanupMigrationFacts = {
  status: 'idle' | 'running' | 'paused' | 'completed_copy_all' | 'done';
  mode: 'copy-all' | 'per-file';
  movedCount: number;
  updatedAt: number;
};

type MigrationMode = CleanupMigrationFacts['mode'];
type MigrationStatus = CleanupMigrationFacts['status'];

export type CleanupEntryState =
  /** A readable ledger with at least one internal original recorded. */
  | 'ledger'
  /** The record exists but cannot be read: NOT «nothing to clean». */
  | 'record-unreadable'
  /** The last recorded run was per-file, which deletes as it copies: no record by design. */
  | 'per-file'
  /** Copy-all moved files but left no readable record: cannot claim it was cleaned. */
  | 'copy-all-unrecorded'
  /** Nothing was ever recorded on this install. */
  | 'no-record';

export type CleanupEntrySummary = {
  state: CleanupEntryState;
  /** Recorded internal originals (0 unless state is 'ledger'). */
  entries: number;
  /** Their recorded size in bytes (0 unless state is 'ledger'). */
  bytes: number;
  /** Ledger rows that could not be parsed and were left out of `entries`. */
  dropped: number;
  /** Videos the migration would still move right now. */
  candidates: number;
  /** The last recorded run's mode, when one is recorded. */
  mode: MigrationMode | null;
  /** The last recorded run's status, when one is recorded. */
  status: MigrationStatus | null;
  /** Whether the destructive action may run. False in this batch, always. */
  actionEnabled: boolean;
  /** 'warn' when the screen must not let the user think there is nothing to check. */
  tone: 'info' | 'warn';
};

export type CleanupEntryInput = {
  ledger: CleanupLedgerRead;
  migration: CleanupMigrationFacts | null;
  candidates: number;
};

/** A run that recorded itself: a saved state with a timestamp and any file touched. */
function hasRecordedRun(
  migration: CleanupEntryInput['migration'],
): migration is NonNullable<CleanupEntryInput['migration']> {
  return migration != null && migration.updatedAt > 0;
}

export function summarizeCleanupEntry(input: CleanupEntryInput): CleanupEntrySummary {
  const candidates = Number.isFinite(input.candidates) ? Math.max(0, input.candidates) : 0;
  const migration = input.migration;
  const base = {
    candidates,
    mode: hasRecordedRun(migration) ? migration.mode : null,
    status: hasRecordedRun(migration) ? migration.status : null,
    actionEnabled: false,
  } as const;

  if (input.ledger.status === 'ok') {
    return {
      ...base,
      state: 'ledger',
      entries: input.ledger.entries.length,
      bytes: input.ledger.entries.reduce(
        (total, entry) => total + Math.max(0, entry.bytes),
        0,
      ),
      dropped: input.ledger.dropped,
      tone: 'info',
    };
  }

  if (input.ledger.status === 'unreadable') {
    // The record is there (or may be); the app just cannot read it. Saying
    // «nothing to clean» here would hide a real, fixable problem.
    return {
      ...base,
      state: 'record-unreadable',
      entries: 0,
      bytes: 0,
      dropped: 0,
      tone: 'warn',
    };
  }

  // ledger.status === 'empty'
  if (!hasRecordedRun(migration) || migration.movedCount <= 0) {
    return {
      ...base,
      state: 'no-record',
      entries: 0,
      bytes: 0,
      dropped: 0,
      tone: 'info',
    };
  }
  if (migration.mode === 'per-file') {
    // Per-file copies and deletes each original as it goes, so an empty ledger
    // is what this mode is SUPPOSED to leave behind.
    return {
      ...base,
      state: 'per-file',
      entries: 0,
      bytes: 0,
      dropped: 0,
      tone: 'info',
    };
  }
  return {
    ...base,
    state: 'copy-all-unrecorded',
    entries: 0,
    bytes: 0,
    dropped: 0,
    tone: 'warn',
  };
}

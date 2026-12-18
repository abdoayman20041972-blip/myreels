/**
 * 8.3.4 — the always-visible «النسخ الداخلية القديمة» entry in the storage
 * screen: what the app can HONESTLY say about the internal originals a
 * copy-all migration kept. PURE.
 *
 * Three reads go in, and each one may be missing, unreadable or unknown:
 *  - the migration ledger (rows recorded at copy time);
 *  - the migration state (mode, status, movedCount);
 *  - how many videos still look like migration candidates right now.
 *
 * Rules this module keeps:
 *  - a failed read is never reported as «zero»: an unreadable record and a
 *    loading read get their own states;
 *  - `mode` and `status` describe what was recorded, they are NOT evidence
 *    that a cleanup ran, that a transfer succeeded, or that no internal
 *    original is waiting;
 *  - an unknown candidate count stays unknown instead of disappearing.
 *
 * Nothing here enables the destructive action: full per-video proof (identity
 * of both copies, streamed authenticated comparison of the whole file) is a
 * separate stage, so `actionEnabled` is false in every state.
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

/** The shape `readMigrationState` answers with. */
export type CleanupMigrationRead =
  | { status: 'ok'; state: CleanupMigrationFacts }
  | { status: 'empty' }
  | { status: 'unreadable'; reason: 'corrupt' | 'db' };

type MigrationMode = CleanupMigrationFacts['mode'];
type MigrationStatus = CleanupMigrationFacts['status'];

export type CleanupEntryState =
  /** A read has not landed yet: say nothing about the library. */
  | 'loading'
  /** A readable ledger with at least one internal original recorded. */
  | 'ledger'
  /** The ledger exists but cannot be read: NOT «nothing to clean». */
  | 'record-unreadable'
  /** The ledger is empty and the migration state itself cannot be read. */
  | 'state-unreadable'
  /** The last recorded run was per-file, which deletes as it copies. */
  | 'per-file'
  /** Copy-all moved files but left no readable record: cannot claim it was cleaned. */
  | 'copy-all-unrecorded'
  /**
   * A run is recorded but no file was counted: it may have been interrupted
   * between switching a row and writing its ledger entry. Not «no record».
   */
  | 'run-unconfirmed'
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
  /** Videos the migration would still move right now, or null when unknown. */
  candidates: number | null;
  /** The last recorded run's mode, when one is readable. */
  mode: MigrationMode | null;
  /** The last recorded run's status, when one is readable. */
  status: MigrationStatus | null;
  /** Whether the destructive action may run. False in this batch, always. */
  actionEnabled: boolean;
  /** 'warn' whenever the screen must not read as «nothing to check». */
  tone: 'info' | 'warn';
};

export type CleanupEntryInput = {
  /** null while the read is still in flight. */
  ledger: CleanupLedgerRead | null;
  /** null while the read is still in flight. */
  migration: CleanupMigrationRead | null;
  /** null when the count could not be taken. */
  candidates: number | null;
};

function knownCandidates(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.floor(value));
}

export function summarizeCleanupEntry(input: CleanupEntryInput): CleanupEntrySummary {
  const candidates = knownCandidates(input.candidates);
  const migrationRead = input.migration;
  const facts = migrationRead?.status === 'ok' ? migrationRead.state : null;
  const base = {
    candidates,
    mode: facts?.mode ?? null,
    status: facts?.status ?? null,
    actionEnabled: false,
  } as const;

  const nothing = { entries: 0, bytes: 0, dropped: 0 } as const;

  if (input.ledger === null || (input.ledger.status === 'empty' && migrationRead === null)) {
    return { ...base, ...nothing, state: 'loading', tone: 'info' };
  }

  if (input.ledger.status === 'ok') {
    return {
      ...base,
      state: 'ledger',
      entries: input.ledger.entries.length,
      bytes: input.ledger.entries.reduce((total, entry) => total + Math.max(0, entry.bytes), 0),
      dropped: input.ledger.dropped,
      // A ledger that lost rows cannot be presented as the whole picture, and
      // neither can one whose migration state never loaded or is corrupt.
      tone: input.ledger.dropped > 0 || migrationRead?.status !== 'ok' ? 'warn' : 'info',
    };
  }

  if (input.ledger.status === 'unreadable') {
    // The record is there (or may be); the app just cannot read it. Saying
    // «nothing to clean» here would hide a real, fixable problem.
    return { ...base, ...nothing, state: 'record-unreadable', tone: 'warn' };
  }

  // ledger.status === 'empty'
  if (migrationRead === null) {
    return { ...base, ...nothing, state: 'loading', tone: 'info' };
  }
  if (migrationRead.status === 'unreadable') {
    // Without the state there is no way to say whether anything ever moved,
    // so this is NOT «no record».
    return { ...base, ...nothing, state: 'state-unreadable', tone: 'warn' };
  }
  if (migrationRead.status === 'empty') {
    return { ...base, ...nothing, state: 'no-record', tone: 'info' };
  }
  if (migrationRead.state.movedCount <= 0) {
    // Zero moved files only means «nothing ever happened» for a state that
    // never started or that finished. A run recorded as running/paused/
    // completed-with-zero may have been interrupted between switching a row
    // and writing its ledger entry, which leaves an internal original on disk
    // with no record — exactly what this entry exists to surface.
    const quiet = migrationRead.state.status === 'idle' || migrationRead.state.status === 'done';
    return quiet
      ? { ...base, ...nothing, state: 'no-record', tone: 'info' }
      : { ...base, ...nothing, state: 'run-unconfirmed', tone: 'warn' };
  }
  if (migrationRead.state.mode === 'per-file') {
    // Per-file copies and deletes each original as it goes, so an empty ledger
    // is what that mode leaves behind. This describes the RECORD only: an
    // earlier copy-all run whose record was overwritten, or a per-file run
    // that stopped early, is not ruled out — hence the warning tone.
    return { ...base, ...nothing, state: 'per-file', tone: 'warn' };
  }
  return { ...base, ...nothing, state: 'copy-all-unrecorded', tone: 'warn' };
}

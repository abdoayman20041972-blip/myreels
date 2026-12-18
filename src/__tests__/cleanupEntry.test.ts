/**
 * 8.3.4 — the always-visible cleanup entry: the pure state machine.
 *
 * The rules under test throughout: the entry only describes what is recorded;
 * a failed or missing read is never «zero»; and mode/status alone are never
 * proof that a cleanup ran, that a transfer succeeded, or that nothing is
 * waiting.
 */
import { summarizeCleanupEntry, type CleanupEntryInput } from '../domain/cleanupEntry';

const okState = (over: Partial<{ status: string; mode: string; movedCount: number; updatedAt: number }> = {}) =>
  ({
    status: 'ok' as const,
    state: {
      status: (over.status ?? 'completed_copy_all') as 'completed_copy_all',
      mode: (over.mode ?? 'copy-all') as 'copy-all',
      movedCount: over.movedCount ?? 12,
      updatedAt: over.updatedAt ?? 1_700_000_000_000,
    },
  });

const copyAllRun = okState();
const perFileRun = okState({ status: 'done', mode: 'per-file', movedCount: 9 });

const row = (bytes: number) => ({ bytes });

describe('the cleanup entry states', () => {
  it('says nothing while a read is still in flight', () => {
    const summary = summarizeCleanupEntry({ ledger: null, migration: null, candidates: null });
    expect(summary.state).toBe('loading');
    expect(summary.tone).toBe('info');
    expect(summary.actionEnabled).toBe(false);
  });

  it('stays in loading while the ledger is empty but the state read has not landed', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: null,
      candidates: 0,
    });
    expect(summary.state).toBe('loading');
  });

  it('reports a readable ledger with its count and total size', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'ok', entries: [row(100), row(250)], dropped: 0 },
      migration: copyAllRun,
      candidates: 0,
    });
    expect(summary.state).toBe('ledger');
    expect(summary.entries).toBe(2);
    expect(summary.bytes).toBe(350);
    expect(summary.actionEnabled).toBe(true);
    expect(summary.tone).toBe('info');
  });

  it('turns the card into a warning when ledger rows had to be dropped', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'ok', entries: [row(10)], dropped: 3 },
      migration: copyAllRun,
      candidates: 0,
    });
    expect(summary.state).toBe('ledger');
    expect(summary.dropped).toBe(3);
    expect(summary.tone).toBe('warn');
  });

  it('never turns an unreadable record into «nothing to clean»', () => {
    for (const reason of ['corrupt', 'shape', 'db'] as const) {
      const summary = summarizeCleanupEntry({
        ledger: { status: 'unreadable', reason },
        migration: copyAllRun,
        candidates: 0,
      });
      expect(summary.state).toBe('record-unreadable');
      expect(summary.tone).toBe('warn');
      expect(summary.actionEnabled).toBe(false);
    }
  });

  it('reports an unreadable migration state instead of «no record»', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: { status: 'unreadable', reason: 'corrupt' },
      candidates: 0,
    });
    expect(summary.state).toBe('state-unreadable');
    expect(summary.tone).toBe('warn');
  });

  it('describes a per-file run without claiming no internal original is left', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: perFileRun,
      candidates: 0,
    });
    expect(summary.state).toBe('per-file');
    expect(summary.mode).toBe('per-file');
    // A prior copy-all run whose record was overwritten is not ruled out.
    expect(summary.tone).toBe('warn');
  });

  it('does not claim a copy-all run was cleaned just because its ledger is empty', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: copyAllRun,
      candidates: 0,
    });
    expect(summary.state).toBe('copy-all-unrecorded');
    expect(summary.tone).toBe('warn');
  });

  it('reports copy-all-unrecorded even while videos still need moving', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: copyAllRun,
      candidates: 4,
    });
    expect(summary.state).toBe('copy-all-unrecorded');
    expect(summary.candidates).toBe(4);
  });

  it('says «no record» only when a saved state says nothing moved', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: { status: 'empty' },
      candidates: 0,
    });
    expect(summary.state).toBe('no-record');
    expect(summary.mode).toBeNull();
    expect(summary.status).toBeNull();
  });

  it('a run recorded as running with zero files is not «no record»', () => {
    for (const status of ['running', 'paused', 'completed_copy_all'] as const) {
      const summary = summarizeCleanupEntry({
        ledger: { status: 'empty' },
        migration: okState({ status, mode: 'copy-all', movedCount: 0 }),
        candidates: 0,
      });
      // It may have been interrupted between switching a row and writing its
      // ledger entry, which leaves an internal original with no record.
      expect(summary.state).toBe('run-unconfirmed');
      expect(summary.tone).toBe('warn');
    }
  });

  it('an idle or finished run with zero files is «no record»', () => {
    for (const status of ['idle', 'done'] as const) {
      const summary = summarizeCleanupEntry({
        ledger: { status: 'empty' },
        migration: okState({ status, mode: 'per-file', movedCount: 0 }),
        candidates: 0,
      });
      expect(summary.state).toBe('no-record');
      expect(summary.tone).toBe('info');
    }
  });

  it('warns when the ledger is readable but the migration state is not', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'ok', entries: [row(10)], dropped: 0 },
      migration: { status: 'unreadable', reason: 'db' },
      candidates: 0,
    });
    expect(summary.state).toBe('ledger');
    expect(summary.tone).toBe('warn');
  });

  it('a saved state with zero moved files is not evidence of a previous run', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: okState({ status: 'idle', mode: 'copy-all', movedCount: 0, updatedAt: 0 }),
      candidates: 0,
    });
    expect(summary.state).toBe('no-record');
  });

  it('keeps an unknown candidate count unknown instead of dropping the line', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: copyAllRun,
      candidates: null,
    });
    expect(summary.candidates).toBeNull();
  });

  it('keeps NaN candidates unknown rather than reading as zero', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: copyAllRun,
      candidates: Number.NaN,
    });
    expect(summary.candidates).toBeNull();
  });

  it('enables the action only when a readable ledger holds a recorded copy', () => {
    expect(
      summarizeCleanupEntry({
        ledger: { status: 'ok', entries: [row(1)], dropped: 0 },
        migration: copyAllRun,
        candidates: 0,
      }).actionEnabled,
    ).toBe(true);
    // Everything else keeps it closed: nothing recorded, unreadable, loading,
    // or a ledger whose rows were all dropped.
    const closed: CleanupEntryInput[] = [
      { ledger: null, migration: null, candidates: null },
      { ledger: { status: 'ok', entries: [], dropped: 0 }, migration: copyAllRun, candidates: 0 },
      { ledger: { status: 'empty' }, migration: copyAllRun, candidates: 0 },
      { ledger: { status: 'empty' }, migration: perFileRun, candidates: 0 },
      { ledger: { status: 'empty' }, migration: { status: 'empty' }, candidates: 2 },
      { ledger: { status: 'empty' }, migration: { status: 'unreadable', reason: 'db' }, candidates: 0 },
      { ledger: { status: 'unreadable', reason: 'db' }, migration: null, candidates: 0 },
      {
        ledger: { status: 'empty' },
        migration: okState({ status: 'running', movedCount: 0 }),
        candidates: 0,
      },
    ];
    for (const input of closed) {
      expect(summarizeCleanupEntry(input).actionEnabled).toBe(false);
    }
  });

  it('reads an empty ledger after a recorded run as «cleaned», not «no record»', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: copyAllRun,
      candidates: 0,
      lastCleanup: { at: 1_700_000_000_000, deleted: 3 },
    });
    expect(summary.state).toBe('cleaned');
    expect(summary.tone).toBe('info');
    expect(summary.actionEnabled).toBe(false);
  });

  it('a recorded run that deleted nothing does not read as «cleaned»', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: copyAllRun,
      candidates: 0,
      lastCleanup: { at: 1_700_000_000_000, deleted: 0 },
    });
    expect(summary.state).not.toBe('cleaned');
  });
});

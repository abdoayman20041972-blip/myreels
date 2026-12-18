/**
 * 8.3.4 — the always-visible cleanup entry: the pure state machine.
 *
 * The rule under test throughout: the entry only ever describes what is
 * recorded. A failed read is never «zero», and mode/status alone are never
 * treated as proof that a cleanup ran or that a transfer succeeded.
 */
import { summarizeCleanupEntry, type CleanupEntryInput } from '../domain/cleanupEntry';

const copyAllRun = {
  status: 'completed_copy_all' as const,
  mode: 'copy-all' as const,
  movedCount: 12,
  updatedAt: 1_700_000_000_000,
};

const perFileRun = {
  status: 'done' as const,
  mode: 'per-file' as const,
  movedCount: 9,
  updatedAt: 1_700_000_000_000,
};

const entry = (bytes: number) => ({
  videoId: 'v',
  oldInternalUri: 'file:///doc/myreels-vault/v',
  externalUri: 'file:///storage/emulated/0/.sys_data_01/v/m_v.mp4',
  bytes,
});

describe('the cleanup entry states', () => {
  it('reports a readable ledger with its count and total size', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'ok', entries: [entry(100), entry(250)], dropped: 0 },
      migration: copyAllRun,
      candidates: 0,
    });
    expect(summary.state).toBe('ledger');
    expect(summary.entries).toBe(2);
    expect(summary.bytes).toBe(350);
    expect(summary.actionEnabled).toBe(false);
    expect(summary.tone).toBe('info');
  });

  it('carries the number of ledger rows it could not parse instead of hiding them', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'ok', entries: [entry(10)], dropped: 3 },
      migration: copyAllRun,
      candidates: 0,
    });
    expect(summary.state).toBe('ledger');
    expect(summary.entries).toBe(1);
    expect(summary.dropped).toBe(3);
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
      // Not zero-meaning: the destructive action is never offered off this.
      expect(summary.actionEnabled).toBe(false);
    }
  });

  it('explains a per-file run: that mode deletes as it copies, so no record exists', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: perFileRun,
      candidates: 0,
    });
    expect(summary.state).toBe('per-file');
    expect(summary.mode).toBe('per-file');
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

  it('says «no record» when nothing was ever recorded', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: null,
      candidates: 0,
    });
    expect(summary.state).toBe('no-record');
    expect(summary.mode).toBeNull();
    expect(summary.status).toBeNull();
  });

  it('treats a saved state with no timestamp and no moved file as no record', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: { status: 'idle', mode: 'copy-all', movedCount: 0, updatedAt: 0 },
      candidates: 0,
    });
    expect(summary.state).toBe('no-record');
  });

  it('a «done» status with zero moved files is not evidence of a previous run', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: { status: 'done', mode: 'per-file', movedCount: 0, updatedAt: 5 },
      candidates: 0,
    });
    expect(summary.state).toBe('no-record');
  });

  it('never enables the action, in any state', () => {
    const inputs: CleanupEntryInput[] = [
      { ledger: { status: 'ok', entries: [entry(1)], dropped: 0 }, migration: copyAllRun, candidates: 0 },
      { ledger: { status: 'empty' }, migration: copyAllRun, candidates: 0 },
      { ledger: { status: 'empty' }, migration: perFileRun, candidates: 0 },
      { ledger: { status: 'empty' }, migration: null, candidates: 2 },
      { ledger: { status: 'unreadable', reason: 'db' }, migration: null, candidates: 0 },
    ];
    for (const input of inputs) {
      expect(summarizeCleanupEntry(input).actionEnabled).toBe(false);
    }
  });

  it('clamps junk counts instead of rendering NaN', () => {
    const summary = summarizeCleanupEntry({
      ledger: { status: 'empty' },
      migration: null,
      candidates: Number.NaN,
    });
    expect(summary.candidates).toBe(0);
  });
});

/**
 * 8.3.4 — reading the migration ledger without ever answering «zero» for a
 * read that failed.
 *
 * Before this, a missing key, a corrupt value and a dead database all came back
 * as `[]`, so the storage screen could not tell «nothing was ever recorded»
 * from «the record is there and I cannot read it».
 */
const mockGetSetting = jest.fn();
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: { storageMigrationLedger: 'storageMigrationLedger' },
  getSetting: (...args: unknown[]) => mockGetSetting(...args),
  setSetting: jest.fn(),
}));

import { readMigrationLedger, readMigrationState } from '../services/storageSettings';

const row = {
  videoId: 'v1',
  oldInternalUri: 'file:///doc/myreels-vault/v1',
  externalUri: 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mp4',
  bytes: 2048,
};

beforeEach(() => {
  mockGetSetting.mockReset();
});

describe('readMigrationLedger', () => {
  it('answers «empty» only when the key was never written', async () => {
    mockGetSetting.mockResolvedValue(null);
    await expect(readMigrationLedger()).resolves.toEqual({ status: 'empty' });
  });

  it('reads the `[]` a finished cleanup wrote as a proven empty record', async () => {
    // confirmDeleteOldInternalCopies saves the kept entries, so a completed
    // cleanup leaves exactly "[]" behind. That is «nothing recorded», not a
    // broken read.
    mockGetSetting.mockResolvedValue('[]');
    await expect(readMigrationLedger()).resolves.toEqual({ status: 'empty' });
  });

  it('reads an empty string as a broken record, not as empty', async () => {
    // The app only ever writes JSON here, so '' is corruption.
    mockGetSetting.mockResolvedValue('');
    await expect(readMigrationLedger()).resolves.toEqual({
      status: 'unreadable',
      reason: 'corrupt',
    });
  });

  it('reads a record written by an older version', async () => {
    // A row carrying extra fields a later version added must still be usable.
    mockGetSetting.mockResolvedValue(
      JSON.stringify([{ ...row, migratedAt: 123, extra: 'x' }]),
    );
    const read = await readMigrationLedger();
    expect(read.status).toBe('ok');
    if (read.status === 'ok') {
      expect(read.entries).toHaveLength(1);
      expect(read.entries[0].videoId).toBe('v1');
      expect(read.dropped).toBe(0);
    }
  });

  it('reports a corrupt value as unreadable, not empty', async () => {
    mockGetSetting.mockResolvedValue('{"not":"an array"');
    await expect(readMigrationLedger()).resolves.toEqual({
      status: 'unreadable',
      reason: 'corrupt',
    });
  });

  it('reports a non-array value as unreadable, not empty', async () => {
    mockGetSetting.mockResolvedValue('{"videoId":"v1"}');
    await expect(readMigrationLedger()).resolves.toEqual({
      status: 'unreadable',
      reason: 'shape',
    });
  });

  it('reports an array with no usable row as unreadable, not empty', async () => {
    mockGetSetting.mockResolvedValue(JSON.stringify([{ videoId: 'v1' }, null, 7]));
    await expect(readMigrationLedger()).resolves.toEqual({
      status: 'unreadable',
      reason: 'shape',
    });
  });

  it('keeps the usable rows and counts the ones it dropped', async () => {
    mockGetSetting.mockResolvedValue(JSON.stringify([row, { videoId: 'broken' }]));
    const read = await readMigrationLedger();
    expect(read.status).toBe('ok');
    if (read.status === 'ok') {
      expect(read.entries).toHaveLength(1);
      expect(read.dropped).toBe(1);
    }
  });

  it('reports a dead database as unreadable, not empty', async () => {
    mockGetSetting.mockRejectedValue(new Error('database is locked'));
    await expect(readMigrationLedger()).resolves.toEqual({
      status: 'unreadable',
      reason: 'db',
    });
  });

  it('counts rows with a broken size as dropped instead of showing them as zero', async () => {
    mockGetSetting.mockResolvedValue(
      JSON.stringify([
        row,
        { ...row, bytes: 'many' },
        { ...row, bytes: -5000 },
        { ...row, bytes: 12.5 },
      ]),
    );
    const read = await readMigrationLedger();
    expect(read.status).toBe('ok');
    if (read.status === 'ok') {
      expect(read.entries).toHaveLength(1);
      expect(read.dropped).toBe(3);
    }
  });
});

describe('readMigrationState', () => {
  const saved = {
    status: 'completed_copy_all',
    mode: 'copy-all',
    lastVideoId: 'v1',
    movedCount: 12,
    movedBytes: 2048,
    failedIds: [],
    updatedAt: 1_700_000_000_000,
  };

  it('reads a saved state', async () => {
    mockGetSetting.mockResolvedValue(JSON.stringify(saved));
    const read = await readMigrationState();
    expect(read.status).toBe('ok');
    if (read.status === 'ok') {
      expect(read.state.mode).toBe('copy-all');
      expect(read.state.movedCount).toBe(12);
    }
  });

  it('answers «empty» only when the key was never written', async () => {
    mockGetSetting.mockResolvedValue(null);
    await expect(readMigrationState()).resolves.toEqual({ status: 'empty' });
  });

  it('reports a corrupt value as unreadable instead of «nothing ever happened»', async () => {
    mockGetSetting.mockResolvedValue('{oops');
    await expect(readMigrationState()).resolves.toEqual({
      status: 'unreadable',
      reason: 'corrupt',
    });
  });

  it('reports a state whose fields are junk as unreadable', async () => {
    mockGetSetting.mockResolvedValue(JSON.stringify({ ...saved, movedCount: 'lots' }));
    await expect(readMigrationState()).resolves.toEqual({
      status: 'unreadable',
      reason: 'corrupt',
    });
    mockGetSetting.mockResolvedValue(JSON.stringify({ ...saved, mode: 'sideways' }));
    await expect(readMigrationState()).resolves.toEqual({
      status: 'unreadable',
      reason: 'corrupt',
    });
  });

  it('rejects a negative or fractional counter instead of reading it as zero', async () => {
    for (const bad of [{ movedCount: -5 }, { movedCount: 0.5 }, { updatedAt: -1 }, { updatedAt: 1.5 }]) {
      mockGetSetting.mockResolvedValue(JSON.stringify({ ...saved, ...bad }));
      await expect(readMigrationState()).resolves.toEqual({
        status: 'unreadable',
        reason: 'corrupt',
      });
    }
  });

  it('reads an empty string as a broken state, not as «nothing happened»', async () => {
    mockGetSetting.mockResolvedValue('');
    await expect(readMigrationState()).resolves.toEqual({
      status: 'unreadable',
      reason: 'corrupt',
    });
  });

  it('reports a dead database as unreadable', async () => {
    mockGetSetting.mockRejectedValue(new Error('database is locked'));
    await expect(readMigrationState()).resolves.toEqual({
      status: 'unreadable',
      reason: 'db',
    });
  });
});

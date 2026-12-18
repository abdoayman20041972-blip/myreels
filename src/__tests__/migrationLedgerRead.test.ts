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

import { readMigrationLedger } from '../services/storageSettings';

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
  it('answers «empty» only when there is genuinely no record', async () => {
    mockGetSetting.mockResolvedValue(null);
    await expect(readMigrationLedger()).resolves.toEqual({ status: 'empty' });
    mockGetSetting.mockResolvedValue('');
    await expect(readMigrationLedger()).resolves.toEqual({ status: 'empty' });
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

  it('rejects rows whose size is not a finite number', async () => {
    mockGetSetting.mockResolvedValue(
      JSON.stringify([{ ...row, bytes: 'many' }, { ...row, bytes: Number.NaN }]),
    );
    await expect(readMigrationLedger()).resolves.toEqual({
      status: 'unreadable',
      reason: 'shape',
    });
  });
});

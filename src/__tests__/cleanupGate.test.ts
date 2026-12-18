import { judgeLedgerRow } from '../domain/cleanupGate';

/**
 * 8.3.4 — the per-row gate in front of every deletion. The ledger is app data
 * that a crash, a partial write or a hand-edited database can leave wrong, and
 * a false positive here deletes the only copy of a video.
 */
const BASE = 'file:///storage/emulated/0/.sys_data_01';
const SANDBOX = 'file:///data/user/0/com.abdo.myreels/files';
const isVault = (uri: string): boolean => uri.startsWith(BASE);
const inSandbox = (uri: string): boolean => uri.startsWith(`${SANDBOX}/`);

const row = {
  videoId: 'v1',
  oldInternalUri: 'file:///data/user/0/com.abdo.myreels/files/myreels-vault/v1.mrlv',
  externalUri: `${BASE}/v/m_v1.mrlv`,
  bytes: 4096,
};

describe('judgeLedgerRow', () => {
  it('accepts a row with two different roots and a positive whole size', () => {
    expect(judgeLedgerRow(row, isVault, inSandbox)).toBe('ok');
  });

  it('refuses a row with no id or no path', () => {
    expect(judgeLedgerRow({ ...row, videoId: '' }, isVault, inSandbox)).toBe('empty-path');
    expect(judgeLedgerRow({ ...row, oldInternalUri: '' }, isVault, inSandbox)).toBe('empty-path');
    expect(judgeLedgerRow({ ...row, externalUri: '' }, isVault, inSandbox)).toBe('empty-path');
    // A dropped field reads as empty, never as a path.
    expect(judgeLedgerRow({ ...row, externalUri: undefined as never }, isVault, inSandbox)).toBe('empty-path');
  });

  it('refuses a row whose two paths are the same file', () => {
    expect(judgeLedgerRow({ ...row, oldInternalUri: row.externalUri }, isVault, inSandbox)).toBe('same-file');
  });

  it('refuses an internal path that sits on the shared volume', () => {
    expect(judgeLedgerRow({ ...row, oldInternalUri: `${BASE}/p/m_other.mrlv` }, isVault, inSandbox)).toBe(
      'internal-not-sandbox',
    );
  });

  it('refuses an external path that is not under the vault root', () => {
    expect(judgeLedgerRow({ ...row, externalUri: 'file:///data/x.mrlv' }, isVault, inSandbox)).toBe(
      'external-not-vault',
    );
    // No vault root at all (the root could not be read) refuses everything.
    expect(judgeLedgerRow(row, () => false, inSandbox)).toBe('external-not-vault');
  });

  it('refuses a zero, negative, fractional or missing size', () => {
    expect(judgeLedgerRow({ ...row, bytes: 0 }, isVault, inSandbox)).toBe('bad-size');
    expect(judgeLedgerRow({ ...row, bytes: -5 }, isVault, inSandbox)).toBe('bad-size');
    expect(judgeLedgerRow({ ...row, bytes: 1.5 }, isVault, inSandbox)).toBe('bad-size');
    expect(judgeLedgerRow({ ...row, bytes: Number.NaN }, isVault, inSandbox)).toBe('bad-size');
    expect(judgeLedgerRow({ ...row, bytes: '4096' as never }, isVault, inSandbox)).toBe('bad-size');
  });

  it('refuses an internal path that is not positively inside the app sandbox', () => {
    // A shared-volume photo, a Download file or the database itself: all of
    // them are «not the vault» and all of them must be refused.
    for (const path of [
      'file:///storage/emulated/0/DCIM/Camera/IMG_0001.mp4',
      'file:///storage/emulated/0/Download/clip.mp4',
      'file:///data/user/0/com.abdo.myreels/databases/myreels.db',
    ]) {
      expect(judgeLedgerRow({ ...row, oldInternalUri: path }, isVault, inSandbox)).toBe(
        'internal-not-sandbox',
      );
    }
  });

  it('refuses every row when the sandbox root could not be read', () => {
    // No root means no proof: the gate closes instead of guessing.
    expect(judgeLedgerRow(row, isVault, () => false)).toBe('internal-not-sandbox');
  });

  it('accepts an internal path anywhere under the sandbox, not just the vault dir', () => {
    expect(
      judgeLedgerRow(
        { ...row, oldInternalUri: `${SANDBOX}/myreels-private/a.mrlv` },
        isVault,
        inSandbox,
      ),
    ).toBe('ok');
  });
});

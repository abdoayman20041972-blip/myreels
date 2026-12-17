import * as fs from 'fs';
import * as path from 'path';
import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';
import { SETTINGS_KEYS, getSetting } from '../data/settingsRepo';
import { checkDecoySecret } from '../domain/decoy';

let mockDb: Awaited<ReturnType<typeof openTestDb>>;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

import {
  clearDecoyPin,
  getDecoyKind,
  setDecoySecret,
  verifyDecoySecret,
} from '../services/decoyPin';
import {
  biometricOpensDecoy,
  evaluatePasswordUnlock,
  evaluatePatternUnlock,
  evaluatePinUnlock,
} from '../services/decoyUnlock';
import { useSettingsStore } from '../state/settingsStore';

const eq = (real: string) => async (s: string) => s === real;

describe('decoy rules for every kind', () => {
  it('needs the same lock method and a valid secret', () => {
    const base = { equalsReal: false };
    expect(
      checkDecoySecret({ ...base, kind: 'pattern', secret: '0-1-2-5', lockMethod: 'pin' }),
    ).toBe('needs-matching-lock');
    expect(
      checkDecoySecret({ ...base, kind: 'pattern', secret: '0-1-2', lockMethod: 'pattern' }),
    ).toBe('bad-format');
    expect(
      checkDecoySecret({ ...base, kind: 'pattern', secret: '0-1-1-2', lockMethod: 'pattern' }),
    ).toBe('bad-format');
    expect(
      checkDecoySecret({ ...base, kind: 'pattern', secret: '0-1-2-5', lockMethod: 'pattern' }),
    ).toBe('ok');
    expect(
      checkDecoySecret({ ...base, kind: 'password', secret: 'short', lockMethod: 'password' }),
    ).toBe('bad-format');
    expect(
      checkDecoySecret({
        ...base,
        kind: 'password',
        secret: 'longenough1',
        lockMethod: 'password',
      }),
    ).toBe('ok');
    expect(
      checkDecoySecret({ equalsReal: true, kind: 'pin', secret: '1234', lockMethod: 'pin' }),
    ).toBe('same-as-real');
  });
});

describe('decoy storage + unlock for pin / pattern / password (real SQLite)', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
  });

  it('pattern: real, decoy, wrong; equal-to-real refused; both checks always run', async () => {
    const real = [0, 1, 2, 5];
    const verifyReal = jest.fn(async (d: number[]) => d.join('-') === real.join('-'));
    expect(
      await setDecoySecret('pattern', '0-3-6-7', {
        lockMethod: 'pattern',
        verifyReal: async (s) => s === '0-1-2-5',
      }),
    ).toBe('ok');
    expect(
      await setDecoySecret('pattern', '0-1-2-5', {
        lockMethod: 'pattern',
        verifyReal: async (s) => s === '0-1-2-5',
      }),
    ).toBe('same-as-real');
    expect(await getDecoyKind()).toBe('pattern');
    expect(await evaluatePatternUnlock(real, verifyReal)).toBe('real');
    expect(await evaluatePatternUnlock([0, 3, 6, 7], verifyReal)).toBe('decoy');
    expect(await evaluatePatternUnlock([8, 7, 6, 3], verifyReal)).toBe('fail');
    expect(await evaluatePatternUnlock([1], verifyReal)).toBe('fail');
  });

  it('password: real, decoy, wrong, and a wrong-kind decoy never matches', async () => {
    expect(
      await setDecoySecret('password', 'decoy-password-1', {
        lockMethod: 'password',
        verifyReal: eq('real-password-1'),
      }),
    ).toBe('ok');
    expect(await evaluatePasswordUnlock('real-password-1', eq('real-password-1'))).toBe('real');
    expect(await evaluatePasswordUnlock('decoy-password-1', eq('real-password-1'))).toBe('decoy');
    expect(await evaluatePasswordUnlock('nope-nope-nope', eq('real-password-1'))).toBe('fail');
    // a PIN typed against a password-kind decoy is never a match
    expect(await verifyDecoySecret('pin', 'decoy-password-1')).toBe(false);
    expect(await evaluatePinUnlock('1234', eq('9999'))).toBe('fail');
  });

  it('every attempt runs the real check AND exactly one decoy-shaped check (equal cost)', async () => {
    const verifyReal = jest.fn(async (p: string) => p === '1111');
    let guarded = 0;
    const guard = <T>(p: Promise<T>): Promise<T> => {
      guarded += 1;
      return p;
    };
    await evaluatePinUnlock('1111', verifyReal, guard); // no decoy: real + dummy
    await evaluatePinUnlock('5555', verifyReal, guard); // no decoy: real + dummy
    expect(guarded).toBe(4);
    await setDecoySecret('pin', '2222', { lockMethod: 'pin', verifyReal: eq('1111') });
    guarded = 0;
    await evaluatePinUnlock('1111', verifyReal, guard); // real
    await evaluatePinUnlock('2222', verifyReal, guard); // decoy
    await evaluatePinUnlock('5555', verifyReal, guard); // wrong
    expect(guarded).toBe(6); // always 2 guarded steps per attempt
  });

  it('biometric opens the decoy only when a decoy of the lock method is set', async () => {
    expect(await biometricOpensDecoy('pin')).toBe(false); // none set
    await setDecoySecret('pin', '2222', { lockMethod: 'pin', verifyReal: eq('1111') });
    expect(await biometricOpensDecoy('pin')).toBe(true);
    expect(await biometricOpensDecoy('password')).toBe(false); // other method
    expect(await biometricOpensDecoy('biometric')).toBe(false);
    expect(await biometricOpensDecoy(null)).toBe(false);
    await clearDecoyPin(); // decoy removed -> real again
    expect(await biometricOpensDecoy('pin')).toBe(false);
    expect(await getSetting(mockDb, SETTINGS_KEYS.decoyKind)).toBeNull();
  });

  it('switching the lock method removes a decoy of another kind; the same method keeps it', async () => {
    await useSettingsStore.getState().enableAppLock('pin', false);
    await setDecoySecret('pin', '2222', { lockMethod: 'pin', verifyReal: eq('1111') });
    await useSettingsStore.getState().enableAppLock('pin', false);
    expect(await getDecoyKind()).toBe('pin');
    await useSettingsStore.getState().enableAppLock('pattern', false);
    expect(await getDecoyKind()).toBeNull();
    await setDecoySecret('pattern', '0-1-2-5', { lockMethod: 'pattern', verifyReal: eq('x') });
    await useSettingsStore.getState().disableAppLock();
    expect(await getDecoyKind()).toBeNull();
    expect(await getSetting(mockDb, SETTINGS_KEYS.decoyPinHash)).toBeNull();
  });
});

describe('guards on direct row readers', () => {
  const srcRoot = path.join(__dirname, '..');
  const walk = (d: string): string[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        return e.name === '__tests__' ? [] : walk(p);
      }
      return /\.tsx?$/.test(e.name) ? [p] : [];
    });
  const files = walk(srcRoot);

  it('only known call sites read ALL rows (the store filters; they never reach the UI)', () => {
    const callers = files
      .filter((f) => /\bgetAllVideos\(/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(srcRoot, f).replace(/\\/g, '/'))
      .sort();
    // libraryStore filters with visibleRows; the rest are background jobs
    // that must see every row (sweep, sync, encryption, migration).
    expect(callers).toEqual([
      'data/videosRepo.ts',
      'services/mediaSync.ts',
      'services/originalHold.ts', // only counts rows (empty-library guard); decoy-guarded
      'services/privateFileSweep.ts',
      'services/storageMigration.ts', // 8.3.0 — the migration reads every row, hidden-only screen
      'services/vaultMigration.ts',
      'services/videoEncryption.ts',
      'state/libraryStore.ts',
    ]);
  });

  it('libraryStore filters its rows for a decoy session', () => {
    const t = fs.readFileSync(path.join(srcRoot, 'state/libraryStore.ts'), 'utf8');
    expect(t).toContain('visibleRows');
  });

  it('screens that read every row are guarded and their tiles hidden in a decoy session', () => {
    const enc = fs.readFileSync(path.join(srcRoot, 'app/settings/encryption.tsx'), 'utf8');
    expect(enc).toContain('<DecoyGuard>');
    const tabs = fs.readFileSync(path.join(srcRoot, 'app/(tabs)/settings.tsx'), 'utf8');
    expect(tabs).toMatch(/decoyActive \? null[\s\S]{0,200}settings\/encryption/);
  });
});

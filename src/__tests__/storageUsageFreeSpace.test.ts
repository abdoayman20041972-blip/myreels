/**
 * 8.3.1 — the migration screen showed «المساحة المتاحة في الوجهة: —» on a first
 * run and «0 ميجابايت» in the refusal message, on a phone with 47.63 GB free.
 *
 * Two causes, both pinned here:
 *  1. the scan only trusted the STORED base, which is written when a migration
 *     reaches «done» — so on a first run there was nothing to measure;
 *  2. the base it did measure was a file:// uri, and the native helper wants a
 *     real filesystem path (StatFs threw → NaN).
 */

const seenPaths: string[] = [];
let storedBase: string | null = null;
let free = 47.63 * 1024 * 1024 * 1024;
let mockAccess = true;

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    size = 0;
    constructor(a: { uri?: string } | string, b?: string) {
      const base = typeof a === 'string' ? a : String(a?.uri ?? '');
      this.uri = b ? `${base}/${b}` : base;
    }
  }
  class Directory {
    uri: string;
    constructor(a: { uri?: string } | string, b?: string) {
      const base = typeof a === 'string' ? a : String(a?.uri ?? '');
      this.uri = b ? `${base}/${b}` : base;
    }
    get exists() {
      return false;
    }
    list() {
      return [];
    }
  }
  return {
    File,
    Directory,
    Paths: {
      document: { uri: 'file:///data/user/0/com.abdo.myreels/files' },
      cache: { uri: 'file:///data/user/0/com.abdo.myreels/cache' },
    },
  };
});

jest.mock('../services/permissions', () => ({
  hasAllFilesAccess: () => mockAccess,
  freeBytesAtPath: (path: string) => {
    seenPaths.push(path);
    return free;
  },
}));

jest.mock('../services/storageSettings', () => ({
  getExternalRootUri: async () => storedBase,
}));

import { scanStorageBreakdown } from '../services/storageUsage';

beforeEach(() => {
  seenPaths.length = 0;
  storedBase = null;
  free = 47.63 * 1024 * 1024 * 1024;
  mockAccess = true;
});

describe('scanStorageBreakdown — the destination volume', () => {
  it('measures the destination even when no migration ever stored a base', async () => {
    const breakdown = await scanStorageBreakdown();
    expect(breakdown.externalRootUri).toBe('file:///storage/emulated/0/.sys_data_01');
    expect(breakdown.externalFreeBytes).toBe(free);
    expect(Number.isFinite(breakdown.externalFreeBytes)).toBe(true);
  });

  it('hands the native helper a filesystem path, never the file:// uri', async () => {
    await scanStorageBreakdown();
    expect(seenPaths).toEqual(['/storage/emulated/0/.sys_data_01']);
    expect(seenPaths.some((p) => p.startsWith('file://'))).toBe(false);
  });

  it('prefers a stored base when there is one', async () => {
    storedBase = 'file:///storage/emulated/0/.sys_data_01';
    const breakdown = await scanStorageBreakdown();
    expect(breakdown.externalRootUri).toBe('file:///storage/emulated/0/.sys_data_01');
    expect(seenPaths).toEqual(['/storage/emulated/0/.sys_data_01']);
  });

  it('keeps the free space readable after a migration (stored base, same path)', async () => {
    storedBase = 'file:///storage/emulated/0/.sys_data_01/';
    await scanStorageBreakdown();
    expect(seenPaths).toEqual(['/storage/emulated/0/.sys_data_01']);
  });
});

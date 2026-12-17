/**
 * 8.3.1 — ONE place decides where the external vault is.
 *
 * 8.3.0 had two: the pre-flight fell back to the device root, everything else
 * read only the stored setting, and that setting is written when a migration
 * reaches «done». On a first run — and between «copied everything» and «done» —
 * the library rows already pointed outside while the rest of the app believed
 * no external folder existed.
 */
let mockRoot: string | null = '/storage/emulated/0';
let mockStored: string | null = null;
let mockThrows = false;

jest.mock('../services/permissions', () => ({
  externalStorageRoot: () => {
    if (mockThrows) {
      throw new Error('native module unavailable');
    }
    return mockRoot;
  },
}));
jest.mock('../services/storageSettings', () => ({
  getExternalRootUri: async () => mockStored,
}));

import { currentExternalBase, resolveExternalBase } from '../services/externalBase';

beforeEach(() => {
  mockRoot = '/storage/emulated/0';
  mockStored = null;
  mockThrows = false;
});

describe('resolveExternalBase', () => {
  it('is the neutral folder on the device volume', () => {
    expect(resolveExternalBase()).toBe('file:///storage/emulated/0/.sys_data_01');
  });

  it('is empty when the native module cannot answer', () => {
    mockRoot = null;
    expect(resolveExternalBase()).toBe('');
  });

  it('is empty instead of throwing when the native call throws', () => {
    mockThrows = true;
    expect(resolveExternalBase()).toBe('');
  });
});

describe('currentExternalBase', () => {
  it('prefers the stored base', async () => {
    mockStored = 'file:///storage/emulated/0/.sys_data_01';
    await expect(currentExternalBase()).resolves.toBe('file:///storage/emulated/0/.sys_data_01');
  });

  it('falls back to the device root when nothing is stored yet', async () => {
    mockStored = null;
    await expect(currentExternalBase()).resolves.toBe('file:///storage/emulated/0/.sys_data_01');
  });

  it('is null when neither answers, never an empty string', async () => {
    mockStored = null;
    mockRoot = null;
    await expect(currentExternalBase()).resolves.toBeNull();
  });
});

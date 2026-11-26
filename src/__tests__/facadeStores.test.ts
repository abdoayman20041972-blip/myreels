import { loadFacadeNotes, saveFacadeNotes } from '../services/facadeNotesStore';
import { loadFacadeEnabled, saveFacadeEnabled } from '../services/facadeSettings';
import { useFacadeStore } from '../state/facadeStore';
import type { FacadeNote } from '../domain/facadeNotes';

/**
 * Phase-3 coverage: the facade (disguise) side stores.
 *
 * facadeNotesStore keeps the notepad facade's notes in its OWN file, apart
 * from the real data — a privacy boundary (the decoy interface must never
 * read or leak real notes). facadeSettings persists the "disguise on" flag
 * in settingsRepo and mirrors it into the in-memory facadeStore.
 */

// In-memory fake file for facade-notes.json.
const mockFileStore: { content: string | null; exists: boolean; failWrite: boolean } = {
  content: null,
  exists: false,
  failWrite: false,
};
jest.mock('expo-file-system', () => ({
  Paths: { document: '/data/files' },
  File: class {
    path: string;
    constructor(a: string, b?: string) {
      this.path = b == null ? a : `${a}/${b}`;
    }
    get exists() {
      return mockFileStore.exists;
    }
    async text() {
      return mockFileStore.content ?? '';
    }
    write(s: string) {
      if (mockFileStore.failWrite) {
        throw new Error('disk full');
      }
      mockFileStore.content = s;
      mockFileStore.exists = true;
    }
  },
}));

// Fake settings repo backed by a Map, with a throw switch.
const mockSettings = new Map<string, string>();
let mockDbShouldThrow = false;
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => {
    if (mockDbShouldThrow) {
      throw new Error('db down');
    }
    return { __fakeDb: true };
  }),
}));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: { facadeEnabled: 'facade_enabled' },
  getSetting: jest.fn(async (_db: unknown, key: string) => mockSettings.get(key) ?? null),
  setSetting: jest.fn(async (_db: unknown, key: string, value: string) => {
    mockSettings.set(key, value);
  }),
}));

const note: FacadeNote = { id: 'n1', title: 'قائمة', body: 'خبز', updatedAt: 1000 };

describe('facadeNotesStore', () => {
  beforeEach(() => {
    mockFileStore.content = null;
    mockFileStore.exists = false;
    mockFileStore.failWrite = false;
  });

  it('first run seeds generic notes and persists them', async () => {
    const notes = await loadFacadeNotes();
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => typeof n.title === 'string' && typeof n.body === 'string')).toBe(true);
    expect(mockFileStore.exists).toBe(true);
    // Second load reads what the first one wrote (no re-seed drift).
    const again = await loadFacadeNotes();
    expect(again).toEqual(notes);
  });

  it('save then load round-trips the notes', async () => {
    saveFacadeNotes([note]);
    const loaded = await loadFacadeNotes();
    expect(loaded).toEqual([note]);
  });

  it('a corrupted file loads as empty instead of crashing', async () => {
    mockFileStore.exists = true;
    mockFileStore.content = '{not json';
    await expect(loadFacadeNotes()).resolves.toEqual([]);
  });

  it('a write failure is swallowed (best effort, no crash)', () => {
    mockFileStore.failWrite = true;
    expect(() => saveFacadeNotes([note])).not.toThrow();
  });
});

describe('facadeSettings', () => {
  beforeEach(() => {
    mockSettings.clear();
    mockDbShouldThrow = false;
    useFacadeStore.getState().dismiss();
    useFacadeStore.getState().setEnabled(false);
  });

  it('load returns false and clears the store when the setting is absent', async () => {
    await expect(loadFacadeEnabled()).resolves.toBe(false);
    expect(useFacadeStore.getState().enabled).toBe(false);
  });

  it('load reads a stored 1 and mirrors it into the facade store', async () => {
    mockSettings.set('facade_enabled', '1');
    await expect(loadFacadeEnabled()).resolves.toBe(true);
    expect(useFacadeStore.getState().enabled).toBe(true);
  });

  it('load survives a dead db and reports false', async () => {
    mockDbShouldThrow = true;
    await expect(loadFacadeEnabled()).resolves.toBe(false);
    expect(useFacadeStore.getState().enabled).toBe(false);
  });

  it('save persists 1/0 and mirrors it into the facade store', async () => {
    await saveFacadeEnabled(true);
    expect(mockSettings.get('facade_enabled')).toBe('1');
    expect(useFacadeStore.getState().enabled).toBe(true);
    await saveFacadeEnabled(false);
    expect(mockSettings.get('facade_enabled')).toBe('0');
    expect(useFacadeStore.getState().enabled).toBe(false);
  });
});

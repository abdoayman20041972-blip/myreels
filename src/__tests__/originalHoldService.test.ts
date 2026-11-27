/** 8.0.0 Phase 2 (F2) — discardHeldFor and the sweep's trash check, against a fake hold folder. */
type FakeFile = { name: string; deleted: boolean; moved?: string };
let mockFiles: FakeFile[] = [];
let mockThrowOnDelete = new Set<string>();
let mockRows = new Map<string, { id: string; storage: string; uri: string }>();
let mockTrash: { video_id: string }[] | 'throw' = [];
let mockExisting = new Set<string>();

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(a: unknown, b?: string) {
      this.uri = typeof a === 'string' ? a : `${(a as { uri: string }).uri}/${b}`;
    }
    get exists() {
      const n = this.uri.split('/').pop() as string;
      return mockExisting.has(this.uri) || mockFiles.some((f) => f.name === n && !f.deleted);
    }
    delete() {
      const n = this.uri.split('/').pop() as string;
      if (mockThrowOnDelete.has(n)) {
        throw new Error('locked');
      }
      const f = mockFiles.find((x) => x.name === n);
      if (f) {
        f.deleted = true;
      }
    }
    async move(t: { uri: string }) {
      const n = this.uri.split('/').pop() as string;
      const f = mockFiles.find((x) => x.name === n);
      if (f) {
        f.moved = t.uri;
        f.deleted = true;
      }
      mockExisting.add(t.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(_b: unknown, name: string) {
      this.uri = `file:///doc/${name}`;
    }
    get exists() {
      return true;
    }
    create() {}
    list() {
      return mockFiles.filter((f) => !f.deleted).map((f) => new File(this, f.name));
    }
  }
  return { File, Directory, Paths: { document: 'doc' } };
});
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({ __fake: true })) }));
jest.mock('../data/videosRepo', () => ({
  getVideoById: jest.fn(async (_db: unknown, id: string) => mockRows.get(id) ?? null),
  restoreRowFile: jest.fn(async () => undefined),
}));
jest.mock('../data/trashRepo', () => ({
  getTrashItems: jest.fn(async () => {
    if (mockTrash === 'throw') {
      throw new Error('db');
    }
    return mockTrash;
  }),
}));
jest.mock('../state/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ hydrate: jest.fn(async () => undefined) }) },
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import { discardHeldFor, sweepHeldOriginals } from '../services/originalHold';
import { heldFileName } from '../domain/originalHold';
import * as videosRepo from '../data/videosRepo';

const NOW = Date.now();

beforeEach(() => {
  mockFiles = [];
  mockThrowOnDelete = new Set();
  mockRows = new Map();
  mockTrash = [];
  mockExisting = new Set();
  (videosRepo.restoreRowFile as jest.Mock).mockClear();
});

describe('discardHeldFor', () => {
  it('removes only the held files of that video', () => {
    mockFiles = [
      { name: heldFileName('v1', NOW, 'a.mp4'), deleted: false },
      { name: heldFileName('v1', NOW, 'a.mrlv'), deleted: false },
      { name: heldFileName('v2', NOW, 'b.mp4'), deleted: false },
      { name: 'unrelated.txt', deleted: false },
    ];
    expect(discardHeldFor('v1')).toBe(2);
    expect(mockFiles.filter((f) => !f.deleted).map((f) => f.name)).toEqual([
      heldFileName('v2', NOW, 'b.mp4'),
      'unrelated.txt',
    ]);
  });
  it('never throws when a delete fails', () => {
    const n = heldFileName('v1', NOW, 'a.mp4');
    mockFiles = [{ name: n, deleted: false }];
    mockThrowOnDelete.add(n);
    expect(discardHeldFor('v1')).toBe(0);
  });
});

describe('sweepHeldOriginals and a user delete', () => {
  it('does NOT restore the parked original of a video that sits in the trash', async () => {
    mockFiles = [{ name: heldFileName('v1', NOW - 1000, 'a.mp4'), deleted: false }];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/myreels-private/gone.mrlv' });
    mockTrash = [{ video_id: 'v1' }];
    const out = await sweepHeldOriginals();
    expect(out).toEqual({ restored: 0, deleted: 0 });
    expect(videosRepo.restoreRowFile).not.toHaveBeenCalled();
    expect(mockFiles[0].deleted).toBe(false);
  });
  it('still restores when the file vanished and the user did NOT delete the video', async () => {
    mockFiles = [{ name: heldFileName('v1', NOW - 1000, 'a.mp4'), deleted: false }];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/myreels-private/gone.mrlv' });
    const out = await sweepHeldOriginals();
    expect(out.restored).toBe(1);
  });
  it('does nothing at all when the trash cannot be read', async () => {
    mockFiles = [{ name: heldFileName('v1', NOW - 1000, 'a.mp4'), deleted: false }];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/myreels-private/gone.mrlv' });
    mockTrash = 'throw';
    expect(await sweepHeldOriginals()).toEqual({ restored: 0, deleted: 0 });
    expect(mockFiles[0].deleted).toBe(false);
  });
});

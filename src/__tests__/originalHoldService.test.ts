/** 8.0.0 Phase 2 (F2) — discardHeldFor and the sweep's trash check, against a fake hold folder. */
type FakeFile = { name: string; deleted: boolean; moved?: string };
let mockFiles: FakeFile[] = [];
let mockThrowOnDelete = new Set<string>();
let mockRows = new Map<string, { id: string; storage: string; uri: string; is_encrypted?: number }>();
let mockVerify: jest.Mock = jest.fn();
let mockAllCount = 1;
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
  getAllVideos: jest.fn(async () => new Array(mockAllCount).fill({})),
}));
jest.mock('../services/videoCrypto', () => ({
  verifyEncryptedMatchesPlain: (...a: unknown[]) => mockVerify(...a),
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

import {
  cancelHeldDiscards,
  discardHeldFor,
  runHeldDiscards,
  sweepHeldOriginals as sweepRaw,
} from '../services/originalHold';

// The boot sweep only QUEUES deletions; tests drain the queue explicitly.
async function sweepHeldOriginals(): Promise<{ restored: number; deleted: number }> {
  const out = await sweepRaw({ autoDrain: false });
  out.deleted += await runHeldDiscards();
  return out;
}
import { heldFileName } from '../domain/originalHold';
import * as videosRepo from '../data/videosRepo';

const NOW = Date.now();

beforeEach(() => {
  mockFiles = [];
  mockThrowOnDelete = new Set();
  mockRows = new Map();
  mockTrash = [];
  mockExisting = new Set();
  mockVerify = jest.fn(async () => undefined);
  mockAllCount = 1;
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

describe('F3: a held file is deleted only when verified', () => {
  const OLD = NOW - 8 * 24 * 60 * 60 * 1000;
  const alive = (enc: number) => {
    mockExisting.add('file:///doc/myreels-private/cur');
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/myreels-private/cur', is_encrypted: enc });
  };
  it('held plaintext + encrypted current verifying: deleted, verified encrypted-vs-plain', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mp4'), deleted: false }];
    alive(1);
    expect((await sweepHeldOriginals()).deleted).toBe(1);
    expect(mockVerify).toHaveBeenCalledWith(
      'file:///doc/myreels-private/cur',
      expect.stringContaining('__a.mp4'),
    );
  });
  it('held encrypted + plain current: verifies the held file as the encrypted side', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mrlv'), deleted: false }];
    alive(0);
    expect((await sweepHeldOriginals()).deleted).toBe(1);
    expect(mockVerify).toHaveBeenCalledWith(
      expect.stringContaining('__a.mrlv'),
      'file:///doc/myreels-private/cur',
    );
  });
  it('KEEPS the held file when verification fails (bad tag, wrong key, differs)', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mp4'), deleted: false }];
    alive(1);
    mockVerify = jest.fn(async () => {
      throw new Error('verification failed');
    });
    expect((await sweepHeldOriginals()).deleted).toBe(0);
    expect(mockFiles[0].deleted).toBe(false);
  });
  it('KEEPS when held and current are the same kind (cannot be compared)', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mp4'), deleted: false }];
    alive(0);
    expect((await sweepHeldOriginals()).deleted).toBe(0);
    expect(mockVerify).not.toHaveBeenCalled();
  });
  it('J3: a parked orphan (no row) is NEVER deleted, with or without a library', async () => {
    mockFiles = [{ name: heldFileName('orphan', OLD, 'a.mrlv'), deleted: false }];
    mockAllCount = 0;
    expect((await sweepHeldOriginals()).deleted).toBe(0);
    mockAllCount = 2;
    expect((await sweepHeldOriginals()).deleted).toBe(0);
    expect(mockFiles[0].deleted).toBe(false);
  });

  it('J3: a non-orphan held file with NO row is kept even when the library has rows', async () => {
    mockFiles = [{ name: heldFileName('gone1', OLD, 'a.mrlv'), deleted: false }];
    mockAllCount = 3;
    expect((await sweepHeldOriginals()).deleted).toBe(0);
    expect(mockFiles[0].deleted).toBe(false);
    expect(mockVerify).not.toHaveBeenCalled();
  });
  it('G1b: a non-orphan held file with no row is kept while its video is in the trash', async () => {
    mockFiles = [{ name: heldFileName('gone1', OLD, 'a.mrlv'), deleted: false }];
    mockTrash = [{ video_id: 'gone1' }];
    expect((await sweepHeldOriginals()).deleted).toBe(0);
    expect(mockFiles[0].deleted).toBe(false);
  });
  it('G1a: trashed, then undone: kept while trashed, verified and deleted after the undo', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mp4'), deleted: false }];
    alive(1);
    mockTrash = [{ video_id: 'v1' }];
    expect(await sweepHeldOriginals()).toEqual({ restored: 0, deleted: 0 });
    mockTrash = []; // undo
    expect((await sweepHeldOriginals()).deleted).toBe(1);
    expect(mockVerify).toHaveBeenCalledTimes(1);
  });

  it('S4: after 24 h an UNPROVEN original is still kept, a proven one is deleted, a 23 h one is untouched', async () => {
    const H = 60 * 60 * 1000;
    mockFiles = [
      { name: heldFileName('v1', Date.now() - 25 * H, 'a.mp4'), deleted: false },
      { name: heldFileName('v2', Date.now() - 25 * H, 'b.mp4'), deleted: false },
      { name: heldFileName('v3', Date.now() - 23 * H, 'c.mp4'), deleted: false },
    ];
    alive(1);
    mockRows.set('v2', { id: 'v2', storage: 'private', uri: 'file:///doc/myreels-private/v2.mrlv', is_encrypted: 1 });
    mockRows.set('v3', { id: 'v3', storage: 'private', uri: 'file:///doc/myreels-private/v3.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/myreels-private/v2.mrlv');
    mockExisting.add('file:///doc/myreels-private/v3.mrlv');
    mockVerify.mockImplementation(async (enc: string) => {
      if (enc.includes('v2')) {
        throw new Error('does not open');
      }
    });
    const out = await sweepHeldOriginals();
    expect(out.deleted).toBe(1); // only v1, which the proof passed
    expect(mockFiles[0].deleted).toBe(true);
    expect(mockFiles[1].deleted).toBe(false); // proof failed: kept
    expect(mockFiles[2].deleted).toBe(false); // not old enough
  });

  it('H5: the boot sweep itself deletes nothing and verifies nothing (deferred)', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mp4'), deleted: false }];
    alive(1);
    const out = await sweepRaw({ autoDrain: false });
    expect(out.deleted).toBe(0);
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockFiles[0].deleted).toBe(false);
    expect(await runHeldDiscards()).toBe(1);
  });
  it('H5: the deferred pass is single-flight and cancellable', async () => {
    mockFiles = [
      { name: heldFileName('v1', OLD, 'a.mp4'), deleted: false },
      { name: heldFileName('v1', OLD + 1, 'b.mp4'), deleted: false },
    ];
    alive(1);
    await sweepRaw({ autoDrain: false });
    const first = runHeldDiscards();
    expect(await runHeldDiscards()).toBe(0); // second concurrent call does nothing
    cancelHeldDiscards();
    const n = await first;
    expect(n).toBeLessThanOrEqual(1);
    expect(mockFiles.filter((f) => !f.deleted).length).toBeGreaterThanOrEqual(1); // stopped early, rest kept
  });
  it('H5: unverifiable held files stay in the hold folder', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mp4'), deleted: false }];
    alive(1);
    mockVerify = jest.fn(async () => {
      throw new Error('key unavailable');
    });
    expect((await sweepHeldOriginals()).deleted).toBe(0);
    expect(mockFiles[0].deleted).toBe(false);
  });

  it('H5: a cancel that arrives BEFORE the deferred pass starts is not lost', async () => {
    mockFiles = [{ name: heldFileName('v1', OLD, 'a.mp4'), deleted: false }];
    alive(1);
    await sweepRaw({ autoDrain: false });
    cancelHeldDiscards(); // backgrounded before the 45 s timer fired
    expect(await runHeldDiscards()).toBe(0);
    expect(mockFiles[0].deleted).toBe(false);
    // the next boot schedules afresh and clears the cancel
    await sweepRaw({ autoDrain: false });
    expect(await runHeldDiscards()).toBe(1);
  });

  it('K2: ONE summary line per pass for kept row-less held files', async () => {
    const { appendErrorLog } = jest.requireMock('../ui/errorLog') as { appendErrorLog: jest.Mock };
    appendErrorLog.mockClear();
    mockFiles = [
      { name: heldFileName('g1', OLD, 'a.mrlv'), deleted: false },
      { name: heldFileName('g2', OLD, 'b.mrlv'), deleted: false },
      { name: heldFileName('orphan', OLD, 'c.mrlv'), deleted: false },
    ];
    await sweepHeldOriginals();
    const lines = appendErrorLog.mock.calls.filter((c) => String(c[0].message).includes('no library row'));
    expect(lines.length).toBe(1);
    expect(lines[0][0].message).toContain('kept 3 held file(s)');
  });
});

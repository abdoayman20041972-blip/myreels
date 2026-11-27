/** 8.0.0 — the user's held-files review: list and delete, against a fake hold folder. */
type FakeFile = { name: string; deleted: boolean; moved?: string; size?: number };
let mockFiles: FakeFile[] = [];
let mockThrowOnDelete = new Set<string>();
let mockRows = new Map<string, { id: string; storage: string; uri: string; is_encrypted?: number }>();
let mockVerify: jest.Mock = jest.fn();
let mockAllCount = 1;
let mockAllThrowAt = 0;
let mockAllCalls = 0;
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
    get size() {
      const n = this.uri.split('/').pop() as string;
      return mockFiles.find((f) => f.name === n)?.size ?? 0;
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
  getAllVideos: jest.fn(async () => {
    if (mockAllThrowAt > 0 && ++mockAllCalls >= mockAllThrowAt) {
      throw new Error('db gone');
    }
    return new Array(mockAllCount).fill({});
  }),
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
let mockDecoy = false;
jest.mock('../state/decoyStore', () => ({ isDecoySession: () => mockDecoy }));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import {
  deleteHeldForReview,
  listHeldForReview,
  runHeldDiscards,
  sweepHeldOriginals,
} from '../services/originalHold';
import { heldFileName } from '../domain/originalHold';

const NOW = Date.now();
const HOLD = 'file:///doc/myreels-hold';
const held = (id: string, file: string, size = 1000): FakeFile => ({
  name: heldFileName(id, NOW - 5000, file),
  deleted: false,
  size,
});
const uriOf = (f: FakeFile): string => `${HOLD}/${f.name}`;
const alive = (f: FakeFile): boolean => !f.deleted;

beforeEach(() => {
  mockFiles = [];
  mockThrowOnDelete = new Set();
  mockRows = new Map();
  mockTrash = [];
  mockExisting = new Set();
  mockVerify = jest.fn(async () => undefined);
  mockDecoy = false;
  mockAllCount = 1;
  mockAllThrowAt = 0;
  mockAllCalls = 0;
});

describe('listHeldForReview', () => {
  it('classifies each held file and shows size and video name', async () => {
    const replaced = held('v1', 'a.mp4', 5000);
    const trashed = held('v2', 'b.mp4');
    const lost = held('v3', 'c.mp4');
    const orphan = held('v4', 'd.mp4');
    mockFiles = [replaced, trashed, lost, orphan, { name: 'stray.txt', deleted: false }];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1, filename: 'a.mp4' } as never);
    mockRows.set('v2', { id: 'v2', storage: 'private', uri: 'file:///doc/p/b.mrlv', is_encrypted: 1 });
    mockRows.set('v3', { id: 'v3', storage: 'private', uri: 'file:///doc/p/gone.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    mockExisting.add('file:///doc/p/b.mrlv');
    mockTrash = [{ video_id: 'v2' }];
    const list = await listHeldForReview();
    const by = Object.fromEntries(list.map((e) => [e.videoId, e]));
    expect(list).toHaveLength(4); // the stray file is never listed
    expect(by.v1).toMatchObject({ state: 'replaced', sizeBytes: 5000, videoName: 'a.mp4' });
    expect(by.v2.state).toBe('in-trash');
    expect(by.v3.state).toBe('only-copy');
    expect(by.v4.state).toBe('no-video');
    expect(mockFiles.every((f) => !f.deleted)).toBe(true); // listing touches nothing
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it('an unreadable trash gives an empty list, not a guess', async () => {
    mockFiles = [held('v1', 'a.mp4')];
    mockTrash = 'throw';
    expect(await listHeldForReview()).toEqual([]);
  });
});

describe('deleteHeldForReview', () => {
  const setup = (): FakeFile => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    return f;
  };

  it('deletes a replaced original only after the proof passes', async () => {
    const f = setup();
    expect(await deleteHeldForReview(uriOf(f))).toBe('deleted');
    expect(mockVerify).toHaveBeenCalledTimes(1);
    expect(alive(f)).toBe(false);
  });

  it('keeps it when the proof fails (key problem, mismatch)', async () => {
    const f = setup();
    mockVerify = jest.fn(async () => {
      throw new Error('verification failed');
    });
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-unverified');
    expect(alive(f)).toBe(true);
  });

  it('never deletes a held file of a trashed video, an only copy, or one in use', async () => {
    const f = setup();
    mockTrash = [{ video_id: 'v1' }];
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    mockTrash = [];
    mockExisting.delete('file:///doc/p/a.mrlv'); // current file vanished: held is the only copy
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    mockExisting.add('file:///doc/p/a.mrlv');
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: uriOf(f), is_encrypted: 0 });
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state'); // the row IS this file
    expect(alive(f)).toBe(true);
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it('a file with no library video needs the separate strong confirmation', async () => {
    const f = held('v9', 'z.mp4');
    mockFiles = [f];
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-confirm');
    expect(alive(f)).toBe(true);
    expect(await deleteHeldForReview(uriOf(f), { confirmedNoVideo: true })).toBe('deleted');
    expect(alive(f)).toBe(false);
  });

  it('judges from fresh state: a stale list entry whose video was trashed meanwhile is kept', async () => {
    const f = setup();
    const before = await listHeldForReview();
    expect(before[0].state).toBe('replaced');
    mockTrash = [{ video_id: 'v1' }]; // the user deleted the video after the list loaded
    expect(await deleteHeldForReview(before[0].uri)).toBe('kept-state');
    expect(alive(f)).toBe(true);
  });

  it('refuses a uri outside the hold folder or a name that is not a held name', async () => {
    mockFiles = [{ name: 'stray.txt', deleted: false }];
    expect(await deleteHeldForReview('file:///doc/myreels-private/a.mrlv')).toBe('missing');
    expect(await deleteHeldForReview(`${HOLD}/stray.txt`)).toBe('kept-state');
    expect(mockFiles[0].deleted).toBe(false);
  });

  it('a missing file is reported, a failing delete never throws', async () => {
    const f = setup();
    expect(await deleteHeldForReview(`${HOLD}/nope`)).toBe('missing');
    mockThrowOnDelete.add(f.name);
    expect(await deleteHeldForReview(uriOf(f))).toBe('error');
    expect(alive(f)).toBe(true);
  });

  it('is refused while the background discard pass runs', async () => {
    const f = setup();
    let release: () => void = () => undefined;
    mockVerify = jest.fn(() => new Promise<void>((r) => (release = r)));
    const old = held('v1', 'old.mp4');
    old.name = heldFileName('v1', NOW - 9 * 24 * 3600 * 1000, 'old.mp4');
    mockFiles.push(old);
    await sweepHeldOriginals({ autoDrain: false });
    const pass = runHeldDiscards();
    await new Promise((r) => setTimeout(r, 20));
    expect(await deleteHeldForReview(uriOf(f))).toBe('busy');
    release();
    await pass;
  });
});

describe('decoy guard inside the service', () => {
  it('a decoy session lists nothing and refuses to delete, even a provably replaced file', async () => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    mockDecoy = true;
    expect(await listHeldForReview()).toEqual([]);
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    expect(mockVerify).not.toHaveBeenCalled();
    expect(alive(f)).toBe(true);
    mockDecoy = false; // the real session sees and may delete it again
    expect(await listHeldForReview()).toHaveLength(1);
    expect(await deleteHeldForReview(uriOf(f))).toBe('deleted');
  });
});

describe('empty or recreated library', () => {
  it('an empty videos table never makes a held file "no-video": it is unverifiable and kept', async () => {
    const f = held('v9', 'z.mp4');
    mockFiles = [f];
    mockAllCount = 0;
    const list = await listHeldForReview();
    expect(list[0].state).toBe('unverifiable');
    expect(await deleteHeldForReview(uriOf(f), { confirmedNoVideo: true })).toBe('kept-state');
    expect(alive(f)).toBe(true);
    mockAllCount = 2; // a healthy library that really has no row for it: the strong confirm still works
    expect((await listHeldForReview())[0].state).toBe('no-video');
    expect(await deleteHeldForReview(uriOf(f), { confirmedNoVideo: true })).toBe('deleted');
  });

  it('a database that fails to open lists nothing and deletes nothing', async () => {
    const f = held('v9', 'z.mp4');
    mockFiles = [f];
    const { openDatabase } = require('../data/db');
    (openDatabase as jest.Mock).mockRejectedValueOnce(new Error('open failed'));
    expect(await listHeldForReview()).toEqual([]);
    (openDatabase as jest.Mock).mockRejectedValueOnce(new Error('open failed'));
    expect(await deleteHeldForReview(uriOf(f), { confirmedNoVideo: true })).toBe('error');
    expect(alive(f)).toBe(true);
  });
});

describe('state changes during the proof, the busy flag and the uri check', () => {
  const setup = (): FakeFile => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    return f;
  };

  it('the video is trashed WHILE the proof runs: the file is kept', async () => {
    const f = setup();
    mockVerify = jest.fn(async () => {
      mockTrash = [{ video_id: 'v1' }];
    });
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    expect(alive(f)).toBe(true);
  });

  it('the current file vanishes WHILE the proof runs: the file is kept', async () => {
    const f = setup();
    mockVerify = jest.fn(async () => {
      mockExisting.delete('file:///doc/p/a.mrlv');
    });
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    expect(alive(f)).toBe(true);
  });

  it('the row now points at another file (converted again) WHILE the proof runs: kept', async () => {
    const f = setup();
    mockVerify = jest.fn(async () => {
      mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/other.mrlv', is_encrypted: 1 });
      mockExisting.add('file:///doc/p/other.mrlv');
    });
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    expect(alive(f)).toBe(true);
  });

  it('the row becomes the plain kind (kind flipped) WHILE the proof runs: kept', async () => {
    const f = setup();
    mockVerify = jest.fn(async () => {
      mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 0 });
    });
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    expect(alive(f)).toBe(true);
  });

  it('while one delete runs, a second delete and the background pass are refused (busy flag)', async () => {
    const f = setup();
    let second: string | undefined;
    let pass: number | undefined;
    mockVerify = jest.fn(async () => {
      second = await deleteHeldForReview(uriOf(f));
      pass = await runHeldDiscards();
    });
    expect(await deleteHeldForReview(uriOf(f))).toBe('deleted');
    expect(second).toBe('busy');
    expect(pass).toBe(0);
    // the flag is released afterwards
    const g = held('v1', 'b.mp4');
    mockFiles = [g];
    expect(await deleteHeldForReview(uriOf(g))).not.toBe('busy');
  });

  it('the flag is released even when the delete throws', async () => {
    const f = setup();
    mockThrowOnDelete.add(f.name);
    expect(await deleteHeldForReview(uriOf(f))).toBe('error');
    mockThrowOnDelete.clear();
    expect(await deleteHeldForReview(uriOf(f))).toBe('deleted');
  });

  it('a uri that climbs out of the hold folder (.., encoded .., nested) is refused', async () => {
    const f = setup();
    for (const bad of [
      `${HOLD}/../myreels-hold/${f.name}`,
      `${HOLD}/%2e%2e/${f.name}`,
      `${HOLD}/sub/${f.name}`,
      `${HOLD}/..`,
      `${HOLD}/.`,
      `${HOLD}/`,
      `${HOLD}/%2e%2e%2f${f.name}`,
    ]) {
      expect(await deleteHeldForReview(bad, { confirmedNoVideo: true })).toBe('missing');
    }
    expect(alive(f)).toBe(true);
    expect(mockVerify).not.toHaveBeenCalled();
  });
});

describe('review gaps: decoy flip and a failing re-judge', () => {
  const setup = (): FakeFile => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    return f;
  };

  it('the session flips to decoy WHILE the proof runs: the file is kept', async () => {
    const f = setup();
    mockVerify = jest.fn(async () => {
      mockDecoy = true;
    });
    expect(await deleteHeldForReview(uriOf(f))).toBe('kept-state');
    expect(alive(f)).toBe(true);
  });

  it('getAllVideos fails in the re-judge (2nd call): error, the file is kept', async () => {
    const f = setup();
    mockAllThrowAt = 2; // 1st call = first judgement, 2nd = the re-judge
    expect(await deleteHeldForReview(uriOf(f))).toBe('error');
    expect(alive(f)).toBe(true);
    expect(mockVerify).toHaveBeenCalledTimes(1); // the proof ran, then the re-judge failed
  });
});

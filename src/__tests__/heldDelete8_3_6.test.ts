/**
 * 8.3.6 — the delete the user asks for is ABSOLUTE, and the folder check is
 * done by NAME, not by comparing uri strings.
 *
 * The regression this file exists for: on device the uri the app built for the
 * hold folder and the uri the file listing returned were not the same text, so
 * `isDirectChild` refused every file as «outside the hold folder» — the screen
 * reported «اتمسح 0» and nothing was ever deleted. The mock below reproduces
 * exactly that: the folder answers a triple-slash uri while every listed file
 * answers a single-slash one.
 */
type FakeFile = { name: string; deleted: boolean; size?: number };
let mockFiles: FakeFile[] = [];
let mockRows = new Map<string, { id: string; storage: string; uri: string; is_encrypted?: number }>();
let mockExisting = new Set<string>();
let mockVerify: jest.Mock = jest.fn();
let mockDecoy = false;

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(a: unknown, b?: string) {
      this.uri = typeof a === 'string' ? a : `${(a as { uri: string }).uri}/${b}`;
    }
    get name() {
      return this.uri.split('/').pop() as string;
    }
    get parentDirectory() {
      const parent = this.uri.slice(0, this.uri.lastIndexOf('/'));
      return { name: parent.split('/').pop(), exists: true, uri: parent };
    }
    get exists() {
      return mockExisting.has(this.uri) || mockFiles.some((f) => f.name === this.name && !f.deleted);
    }
    get size() {
      return mockFiles.find((f) => f.name === this.name)?.size ?? 0;
    }
    delete() {
      const f = mockFiles.find((x) => x.name === this.name);
      if (f) {
        f.deleted = true;
      }
    }
    async move() {}
  }
  class Directory {
    uri: string;
    constructor(_b: unknown, name: string) {
      // the FOLDER answers the triple-slash form the app builds...
      this.uri = `file:///doc/${name}`;
    }
    get exists() {
      return true;
    }
    create() {}
    list() {
      // ...while every listed file answers the single-slash form the native
      // listing returns. These two never matched, and the old check compared them.
      return mockFiles
        .filter((f) => !f.deleted)
        .map((f) => new File(`file:/doc/myreels-hold/${f.name}`));
    }
  }
  return { File, Directory, Paths: { document: 'doc' } };
});
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({ __fake: true })) }));
jest.mock('../data/videosRepo', () => ({
  getVideoById: jest.fn(async (_db: unknown, id: string) => mockRows.get(id) ?? null),
  restoreRowFile: jest.fn(async () => undefined),
  getAllVideos: jest.fn(async () => new Array(2).fill({})),
}));
jest.mock('../services/videoCrypto', () => ({
  verifyEncryptedMatchesPlain: (...a: unknown[]) => mockVerify(...a),
}));
jest.mock('../data/trashRepo', () => ({ getTrashItems: jest.fn(async () => []) }));
jest.mock('../state/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ hydrate: jest.fn(async () => undefined) }) },
}));
jest.mock('../state/decoyStore', () => ({ isDecoySession: () => mockDecoy }));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import { deleteHeldFile, inspectHeldFile, listHeldForReview } from '../services/originalHold';
import { heldFileName } from '../domain/originalHold';

const NOW = Date.now();
const held = (id: string, file: string, size = 1000): FakeFile => ({
  name: heldFileName(id, NOW - 5000, file),
  deleted: false,
  size,
});

beforeEach(() => {
  mockFiles = [];
  mockRows = new Map();
  mockExisting = new Set();
  mockVerify = jest.fn(async () => undefined);
  mockDecoy = false;
});

describe('8.3.6 — the folder check is by NAME, not by uri text', () => {
  it('deletes a file whose listed uri has a different form from the folder uri', async () => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    const listed = await listHeldForReview();
    expect(listed.failed).toBe(false);
    const uri = listed.items[0].uri; // 'file:/doc/myreels-hold/<name>'
    expect(uri.startsWith('file:/doc/')).toBe(true);
    expect(await deleteHeldFile(uri)).toMatchObject({ ok: true });
    expect(f.deleted).toBe(true);
  });

  it('the proof runs too (it used to answer «outside-hold» for every file)', async () => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    const listed = await listHeldForReview();
    const inspection = await inspectHeldFile(listed.items[0].uri);
    expect(inspection.proof).toBe('identical');
    expect(mockVerify).toHaveBeenCalledTimes(1);
  });
});

describe('8.3.6 — no state stops a delete', () => {
  const setup = (): FakeFile => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: 'file:///doc/p/a.mrlv', is_encrypted: 1 });
    mockExisting.add('file:///doc/p/a.mrlv');
    return f;
  };

  it('deletes even when the proof says the other copy DIFFERS', async () => {
    const f = setup();
    mockVerify = jest.fn(async () => {
      throw new Error('content differs');
    });
    const listed = await listHeldForReview();
    const result = await deleteHeldFile(listed.items[0].uri);
    expect(result).toMatchObject({ ok: true, proof: 'differs' });
    expect(f.deleted).toBe(true);
  });

  it('deletes a file whose row is the file itself (in-use)', async () => {
    const f = setup();
    mockRows.set('v1', { id: 'v1', storage: 'private', uri: `file:/doc/myreels-hold/${f.name}`, is_encrypted: 0 });
    const listed = await listHeldForReview();
    expect(listed.items[0].state).toBe('in-use');
    expect(await deleteHeldFile(listed.items[0].uri)).toMatchObject({ ok: true });
    expect(f.deleted).toBe(true);
  });

  it('deletes a file with no library row at all (no-video)', async () => {
    const f = held('v9', 'z.mp4');
    mockFiles = [f];
    const listed = await listHeldForReview();
    expect(listed.items[0].state).toBe('no-video');
    expect(await deleteHeldFile(listed.items[0].uri)).toMatchObject({ ok: true });
    expect(f.deleted).toBe(true);
  });
});

describe('8.3.6 — the rails that are left', () => {
  it('a decoy session deletes nothing', async () => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    mockDecoy = true;
    expect(await deleteHeldFile(`file:/doc/myreels-hold/${f.name}`)).toEqual({
      ok: false,
      reason: 'decoy',
    });
    expect(f.deleted).toBe(false);
  });

  it('a missing file is reported, never thrown', async () => {
    expect(await deleteHeldFile('file:/doc/myreels-hold/nope__1__x.mp4')).toEqual({
      ok: false,
      reason: 'missing',
    });
  });

  it('a uri that climbs out of the folder is refused and nothing outside is touched', async () => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    for (const bad of [
      'file:/doc/myreels-hold/../myreels-private/x.mrlv',
      'file:/doc/myreels-hold/%2e%2e/x.mrlv',
      'file:/doc/myreels-hold/..',
      'file:/doc/myreels-hold/',
    ]) {
      const result = await deleteHeldFile(bad);
      expect(result.ok).toBe(false);
      expect(['outside-hold', 'missing']).toContain((result as { reason: string }).reason);
    }
    expect(f.deleted).toBe(false);
  });

  it('the delete always targets the file INSIDE the hold folder, whatever uri it was handed', async () => {
    const f = held('v1', 'a.mp4');
    mockFiles = [f];
    // a uri from somewhere else entirely, naming the same file
    const result = await deleteHeldFile(`file:/doc/elsewhere/${f.name}`);
    expect(result).toMatchObject({ ok: true });
    expect(f.deleted).toBe(true);
  });
});

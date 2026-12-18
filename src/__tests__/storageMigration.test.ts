import { buildHeader } from '../domain/videoCrypto';
import { MRLV_HEADER_BYTES, encryptedSizeFor } from '../domain/videoCrypto';
import type {
  MigrationCandidate,
  MigrationDb,
  MigrationFileInfo,
  MigrationIo,
} from '../services/storageMigration';

/**
 * 8.3.0 — the migration's safety rules, against an in-memory filesystem and an
 * in-memory database.
 *
 * What these tests exist for (each one is a way to lose a video):
 *  - a copy that does not match its source must never replace anything;
 *  - the internal original must survive until the user confirms the delete;
 *  - a row that changed under the copy must not be overwritten;
 *  - too little space must BLOCK, never silently downgrade to the mode that
 *    deletes originals;
 *  - a pause must resume where it stopped, not start over;
 *  - plaintext (unencrypted) videos are never candidates.
 */

const mockBase = 'file:///storage/emulated/0/.sys_data_01';

/* ── the fake filesystem ─────────────────────────────────────────────── */

const fs = new Map<string, Uint8Array>();
const dirs = new Set<string>();
let copyCorrupt: 'none' | 'truncate' | 'flip' = 'none';
let promoteLosesFile = false;

function fileInfo(uri: string): MigrationFileInfo {
  const bytes = fs.get(uri) ?? new Uint8Array(0);
  return { uri, name: uri.split('/').pop() ?? 'f', size: bytes.length };
}

const fakeIo: MigrationIo = {
  exists: (uri) => fs.has(uri),
  size: (uri) => fs.get(uri)?.length ?? 0,
  remove: (uri) => {
    fs.delete(uri);
  },
  ensureDir: (uri) => {
    dirs.add(uri);
    return true;
  },
  probeWritable: async () => true,
  listFiles: (uri) => [...fs.keys()].filter((u) => u.startsWith(`${uri}/`)).map(fileInfo),
  async copyChunked(src, part, onChunk) {
    const data = fs.get(src);
    if (!data) {
      throw new Error('missing source');
    }
    let copy = data.slice();
    if (copyCorrupt === 'truncate') {
      copy = copy.slice(0, Math.max(0, copy.length - 1));
    } else if (copyCorrupt === 'flip') {
      copy = copy.slice();
      copy[copy.length - 1] = (copy[copy.length - 1] + 1) & 0xff;
    }
    fs.set(part, copy);
    onChunk?.(copy.length);
    return copy.length;
  },
  async readHeaderBytes(uri) {
    const data = fs.get(uri);
    if (!data || data.length < MRLV_HEADER_BYTES) {
      return null;
    }
    return data.slice(0, MRLV_HEADER_BYTES);
  },
  async sameContent(a, b) {
    const x = fs.get(a);
    const y = fs.get(b);
    if (!x || !y || x.length !== y.length) {
      return false;
    }
    return x.every((byte, i) => byte === y[i]);
  },
  async promote(part, dest) {
    const data = fs.get(part);
    if (!data) {
      throw new Error('missing part');
    }
    fs.delete(part);
    if (!promoteLosesFile) {
      fs.set(dest, data);
    }
  },
};

/* ── the fake database ───────────────────────────────────────────────── */

type Row = MigrationCandidate & { rowUri: string };
let rows: Row[] = [];
let unencryptedCount = 0;
import type { MigrationState } from '../services/storageSettings';

let mockState: MigrationState = {
  status: 'idle',
  mode: 'copy-all',
  lastVideoId: null,
  movedCount: 0,
  movedBytes: 0,
  failedIds: [],
  updatedAt: 0,
};
let mockLedger: {
  videoId: string;
  oldInternalUri: string;
  externalUri: string;
  bytes: number;
}[] = [];
let targetMode: 'internal' | 'external' = 'internal';
const playCacheCleared: string[] = [];
let switchCalls = 0;
let switchReturns: (() => boolean) | null = null;

const fakeDb: MigrationDb = {
  async listCandidates() {
    return rows
      .filter((r) => !r.uri.startsWith(mockBase))
      .map((r) => ({ id: r.id, uri: r.uri, sizeBytes: r.sizeBytes }));
  },
  async countUnencryptedPrivate() {
    return unencryptedCount;
  },
  async currentUri(id) {
    // The row still sits where it was: the copy is provably unwanted.
    return rows.find((r) => r.id === id)?.uri ?? null;
  },
  async switchUri(id, oldUri, newUri) {
    switchCalls += 1;
    if (switchReturns) {
      return switchReturns();
    }
    const row = rows.find((r) => r.id === id && r.uri === oldUri);
    if (!row) {
      return false;
    }
    row.uri = newUri;
    return true;
  },
  refreshRow(id, newUri) {
    const row = rows.find((r) => r.id === id);
    if (row) {
      row.rowUri = newUri;
    }
  },
  async getState() {
    return { ...mockState, failedIds: [...mockState.failedIds] };
  },
  async saveState(next) {
    mockState = { ...next, failedIds: [...next.failedIds] };
  },
  async getLedger() {
    return [...mockLedger];
  },
  async saveLedger(entries) {
    mockLedger = [...entries];
  },
  async setTargetMode(mode) {
    targetMode = mode;
  },
  removePlayCacheFor(id) {
    playCacheCleared.push(id);
  },
};

jest.mock('expo-file-system', () => ({
  Paths: { document: { uri: 'file:///data/user/0/com.abdo.myreels/files' } },
  File: class {},
  Directory: class {},
  FileMode: { ReadOnly: 'r', Truncate: 'w' },
}));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/videosRepo', () => ({ getAllVideos: jest.fn(async () => []) }));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../state/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ videos: new Map() }), setState: jest.fn() },
}));
jest.mock('../services/privateStore', () => ({ ensureNomediaFile: () => true }));
jest.mock('../services/videoCrypto', () => ({ cleanPlaybackTemp: jest.fn() }));
jest.mock('../services/permissions', () => ({
  hasAllFilesAccess: () => true,
  externalStorageRoot: () => '/storage/emulated/0',
  freeBytesAtPath: () => mockFree,
}));
jest.mock('../services/storageSettings', () => ({
  getExternalRootUri: async () => mockBase,
  getMigrationState: async () => mockState,
  getMigrationLedger: async () => mockLedger,
  setExternalRootUri: async () => undefined,
  setMigrationLedger: async () => undefined,
  setMigrationState: async () => undefined,
  setStorageTargetMode: async () => undefined,
}));

let mockFree = 50 * 1024 * 1024 * 1024;

import {
  cleanupLeftoverParts,
  confirmDeleteOldInternalCopies,
  pauseMigration,
  prepareMigration,
  resetMigrationStateForTests,
  runMigration,
  startMigration,
} from '../services/storageMigration';

/* ── helpers ─────────────────────────────────────────────────────────── */

const MB = 1024 * 1024;

/** A real MRLV file body: header + one sealed chunk (the bytes are opaque). */
function encryptedFile(plainSize: number): Uint8Array {
  const header = buildHeader({ chunkSize: MB, plainSize, noncePrefix: new Uint8Array(8) });
  const total = encryptedSizeFor(plainSize, MB);
  const out = new Uint8Array(total);
  out.set(header, 0);
  for (let i = MRLV_HEADER_BYTES; i < total; i += 1) {
    out[i] = i & 0xff;
  }
  return out;
}

const INTERNAL_VAULT = 'file:///data/user/0/com.abdo.myreels/files/myreels-vault';
const INTERNAL_PRIVATE = 'file:///data/user/0/com.abdo.myreels/files/myreels-private';

/** A row whose DECLARED size is huge but whose bytes are tiny: the space
 *  arithmetic is what is under test, not a real 900 MB allocation. */
function seedSized(id: string, dir: string, declaredBytes: number): string {
  const uri = `${dir}/${id}.mrlv`;
  fs.set(uri, encryptedFile(64));
  rows.push({ id, uri, rowUri: uri, sizeBytes: declaredBytes });
  return uri;
}

function seed(id: string, dir: string, plainSize: number): string {
  const uri = `${dir}/${id}.mrlv`;
  fs.set(uri, encryptedFile(plainSize));
  rows.push({ id, uri, rowUri: uri, sizeBytes: plainSize });
  return uri;
}

beforeEach(() => {
  fs.clear();
  dirs.clear();
  rows = [];
  mockLedger = [];
  mockState = {
    status: 'idle',
    mode: 'copy-all',
    lastVideoId: null,
    movedCount: 0,
    movedBytes: 0,
    failedIds: [],
    updatedAt: 0,
  };
  targetMode = 'internal';
  unencryptedCount = 0;
  copyCorrupt = 'none';
  promoteLosesFile = false;
  switchCalls = 0;
  switchReturns = null;
  playCacheCleared.length = 0;
  mockFree = 50 * 1024 * 1024 * 1024;
  resetMigrationStateForTests();
});

/* ── Option B: copy all first ────────────────────────────────────────── */

describe('Option B (copy-all) — the default', () => {
  it('copies and verifies every file, keeps the internal originals, and waits for the confirm', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    const b = seed('b', INTERNAL_PRIVATE, 2000);

    const result = await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(result.status).toBe('completed_copy_all');
    expect(result.movedCount).toBe(2);
    expect(result.movedBytes).toBe(encryptedSizeFor(1000) + encryptedSizeFor(2000));
    expect(result.failedIds).toEqual([]);
    // The rows point at the external copies...
    expect(rows.map((r) => r.uri)).toEqual([
      `${mockBase}/v/m_a.mrlv`,
      `${mockBase}/p/m_b.mrlv`,
    ]);
    // ...the copies really hold the same bytes...
    expect(fs.get(`${mockBase}/v/m_a.mrlv`)).toEqual(fs.get(a));
    expect(fs.get(`${mockBase}/p/m_b.mrlv`)).toEqual(fs.get(b));
    // ...and the internal originals are STILL THERE, recorded in the mockLedger.
    expect(fs.has(a)).toBe(true);
    expect(fs.has(b)).toBe(true);
    expect(mockLedger.map((e) => e.videoId).sort()).toEqual(['a', 'b']);
    expect(mockLedger.every((e) => e.oldInternalUri.startsWith('file:///data/'))).toBe(true);
    // Nothing is deleted, nothing is switched to external yet.
    expect(targetMode).toBe('internal');
    expect(playCacheCleared).toEqual([]);
  });

  it('the explicit confirm deletes the internal copies and only then makes external the target', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(1);
    // The ledger records the FILE's bytes (the encrypted size), because that is
    // what the delete actually frees.
    expect(cleanup.bytes).toBe(encryptedSizeFor(1000));
    expect(cleanup.failed).toEqual([]);
    expect(fs.has(a)).toBe(false);
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(true);
    expect(mockLedger).toEqual([]);
    expect(targetMode).toBe('external');
    expect(mockState.status).toBe('done');
  });

  it('reports WHY a row was skipped, not just that it was', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    fs.delete(`${mockBase}/v/m_a.mrlv`);

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'external-missing' }]);
  });

  it('skips a row whose external file has a different size', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    // Same path, different bytes: it cannot be the copy the ledger recorded.
    fs.set(`${mockBase}/v/m_a.mrlv`, new Uint8Array(10));

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'size-mismatch' }]);
    expect(fs.has(a)).toBe(true);
  });

  it('skips a row that no longer points at the verified copy', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    // The row moved to some other file after the migration.
    const row = rows.find((r) => r.id === 'a');
    if (row) {
      row.uri = 'file:///data/other.mrlv';
    }

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'row-moved' }]);
    expect(fs.has(a)).toBe(true);
    expect(mockLedger).toHaveLength(1);
  });

  it('skips a row whose current uri cannot be read at all', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const blindDb: MigrationDb = {
      ...fakeDb,
      async currentUri() {
        throw new Error('database is locked');
      },
    };

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: blindDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'row-moved' }]);
  });

  it('a confirm never deletes an internal copy whose external file is not provably there', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    fs.delete(`${mockBase}/v/m_a.mrlv`); // the copy vanished behind our back

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.failed).toEqual(['a']);
    expect(fs.has(a)).toBe(true); // the only remaining copy stays
    expect(mockLedger).toHaveLength(1);
  });
});

/* ── Option A: per file ──────────────────────────────────────────────── */

describe('Option A (per-file) — manual only', () => {
  it('copies, verifies, switches the row, deletes the original and clears its play cache', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);

    const result = await runMigration({ mode: 'per-file', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(result.status).toBe('done');
    expect(fs.has(a)).toBe(false);
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(true);
    expect(mockLedger).toEqual([]);
    expect(playCacheCleared).toEqual(['a']);
    expect(targetMode).toBe('external');
  });

  it('is never chosen automatically when space is short', async () => {
    seedSized('a', INTERNAL_VAULT, 400 * MB);
    seedSized('big', INTERNAL_VAULT, 900 * MB);
    mockFree = 600 * MB; // enough for per-file, NOT for copy-all

    const result = await startMigration({
      mode: 'copy-all',
      externalBase: mockBase,
      io: fakeIo,
      db: fakeDb,
    });

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('unreachable');
    }
    expect(result.reason).toBe('no-space');
    // Still copy-all, still nothing copied, nothing deleted.
    expect(rows.every((r) => r.uri.startsWith('file:///data/'))).toBe(true);
    expect(fs.has(`${INTERNAL_VAULT}/a.mrlv`)).toBe(true);
    expect(mockState.status).toBe('idle');
  });
});

/* ── verification gates ──────────────────────────────────────────────── */

describe('verification failures roll everything back', () => {
  it('a short copy deletes the .part and leaves the source and the row alone', async () => {
    const a = seed('a', INTERNAL_VAULT, 2000);
    copyCorrupt = 'truncate';

    const result = await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(result.status).toBe('paused');
    expect(result.failedIds).toEqual(['a']);
    expect(fs.has(`${mockBase}/v/m_a.mrlv.part`)).toBe(false);
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(false);
    expect(fs.get(a)).toEqual(encryptedFile(2000));
    expect(rows[0].uri).toBe(a);
    expect(switchCalls).toBe(0);
    expect(mockLedger).toEqual([]);
  });

  it('a byte that differs (same size) is caught by the content gate', async () => {
    const a = seed('a', INTERNAL_VAULT, 2000);
    copyCorrupt = 'flip';

    const result = await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(result.failedIds).toEqual(['a']);
    expect(fs.has(`${mockBase}/v/m_a.mrlv.part`)).toBe(false);
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(false);
    expect(rows[0].uri).toBe(a);
  });

  it('a file whose MRLV header disagrees with its size never reaches the destination', async () => {
    const uri = `${INTERNAL_VAULT}/bad.mrlv`;
    // Valid header (plainSize 1000) but a body that is NOT encryptedSizeFor(1000).
    const bytes = new Uint8Array(encryptedSizeFor(1000) + 5);
    bytes.set(buildHeader({ chunkSize: MB, plainSize: 1000, noncePrefix: new Uint8Array(8) }), 0);
    fs.set(uri, bytes);
    rows.push({ id: 'bad', uri, rowUri: uri, sizeBytes: bytes.length });

    const result = await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(result.failedIds).toEqual(['bad']);
    expect(fs.has(`${mockBase}/v/m_bad.mrlv`)).toBe(false);
    expect(fs.has(uri)).toBe(true);
    expect(rows[0].uri).toBe(uri);
  });

  it('a rename that produces no file stops the run with the source intact', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    promoteLosesFile = true;

    const result = await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(result.failedIds).toEqual(['a']);
    expect(fs.has(a)).toBe(true);
    expect(rows[0].uri).toBe(a);
  });
});

/* ── the conditional row switch ──────────────────────────────────────── */

describe('the row switch is conditional', () => {
  it('changes === 0 keeps the source and drops the fresh copy', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    switchReturns = () => false; // the row moved/was deleted while copying

    const result = await runMigration({ mode: 'per-file', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(result.failedIds).toEqual(['a']);
    expect(fs.has(a)).toBe(true); // never deleted without the switch
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(false);
    expect(playCacheCleared).toEqual([]);
    expect(targetMode).toBe('internal');
  });
});

/* ── pause / resume ──────────────────────────────────────────────────── */

describe('pause and resume', () => {
  it('pausing after one file leaves a resumable state, and the resume finishes the rest', async () => {
    const a = seed('a', INTERNAL_VAULT, 100);
    const b = seed('b', INTERNAL_VAULT, 200);
    const c = seed('c', INTERNAL_VAULT, 300);
    let stop = true;

    const first = await runMigration({
      mode: 'copy-all',
      externalBase: mockBase,
      io: fakeIo,
      db: fakeDb,
      shouldPause: () => {
        if (!stop) {
          return false;
        }
        stop = false;
        return true;
      },
    });
    // shouldPause() is checked BEFORE the first file, so this run moves none.
    expect(first.status).toBe('paused');
    expect(first.movedCount).toBe(0);

    stop = false;
    const second = await runMigration({
      mode: 'copy-all',
      externalBase: mockBase,
      io: fakeIo,
      db: fakeDb,
      shouldPause: () => false,
    });
    expect(second.status).toBe('completed_copy_all');
    expect(second.movedCount).toBe(3);
    // Only the files not yet moved are copied: all three here, in size order.
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(true);
    expect(fs.has(`${mockBase}/v/m_b.mrlv`)).toBe(true);
    expect(fs.has(`${mockBase}/v/m_c.mrlv`)).toBe(true);

    // A third run finds nothing left and changes nothing.
    const third = await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    expect(third.total).toBe(0);
    expect(third.movedCount).toBe(3); // the counter is the persisted total
  });

  it('pauseMigration() stops the loop between files and persists "paused"', async () => {
    seed('a', INTERNAL_VAULT, 100);
    seed('b', INTERNAL_VAULT, 200);
    const run = runMigration({
      mode: 'copy-all',
      externalBase: mockBase,
      io: {
        ...fakeIo,
        async copyChunked(src, part, onChunk) {
          const written = await fakeIo.copyChunked(src, part, onChunk);
          pauseMigration(); // the user tapped pause while this file was copying
          return written;
        },
      },
      db: fakeDb,
    });
    const result = await run;
    expect(result.status).toBe('paused');
    expect(result.movedCount).toBe(1);
    expect(mockState.status).toBe('paused');
    expect(mockState.lastVideoId).toBe('a');
  });
});

/* ── pre-flight ──────────────────────────────────────────────────────── */

describe('pre-flight', () => {
  it('counts the plaintext items that stay inside and never treats them as candidates', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    unencryptedCount = 3;

    const pre = await prepareMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(pre.hasAccess).toBe(true);
    expect(pre.foldersReady).toBe(true);
    expect(pre.candidates.map((c) => c.id)).toEqual(['a']);
    expect(pre.unmigratedTotalBytes).toBe(1000);
    expect(pre.skippedUnencryptedVideos).toBe(3);
    expect(pre.requiredBytes).toBe(1000 + 500 * MB);
    expect(pre.enoughSpace).toBe(true);
    expect(pre.missingBytes).toBe(0);
  });

  it('reports the exact missing megabytes instead of starting', async () => {
    seedSized('a', INTERNAL_VAULT, 400 * MB);
    mockFree = 100 * MB;

    const pre = await prepareMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(pre.enoughSpace).toBe(false);
    expect(pre.missingBytes).toBe(pre.requiredBytes - 100 * MB);

    const start = await startMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    expect(start.ok).toBe(false);
    if (!start.ok) {
      expect(start.reason).toBe('no-space');
    }
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(false);
  });

  it('an unmeasurable destination volume is read as "no space", not as "fine"', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    mockFree = Number.NaN;

    const pre = await prepareMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    expect(pre.enoughSpace).toBe(false);
    expect(pre.missingBytes).toBe(pre.requiredBytes);
  });

  it('a failed candidate read is UNKNOWN, not «nothing to move»', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    const brokenDb: MigrationDb = {
      ...fakeDb,
      async listCandidates() {
        throw new Error('database is locked');
      },
    };

    const pre = await prepareMigration({
      mode: 'copy-all',
      externalBase: mockBase,
      io: fakeIo,
      db: brokenDb,
    });

    expect(pre.candidatesKnown).toBe(false);
    expect(pre.candidates).toEqual([]);

    // The healthy path still reports a known list.
    const ok = await prepareMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    expect(ok.candidatesKnown).toBe(true);
  });

  it('nothing to move is reported as such, without touching anything', async () => {
    const start = await startMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    expect(start.ok).toBe(false);
    if (!start.ok) {
      expect(start.reason).toBe('no-candidates');
    }
    expect(switchCalls).toBe(0);
  });
});

/* ── leftovers ───────────────────────────────────────────────────────── */

describe('cleanupLeftoverParts', () => {
  it('deletes only the .part files and reports what it freed', async () => {
    fs.set(`${mockBase}/v/m_a.mrlv`, new Uint8Array(10));
    fs.set(`${mockBase}/v/m_b.mrlv.part`, new Uint8Array(7));
    fs.set(`${mockBase}/p/m_c.mrlv.part`, new Uint8Array(3));

    const result = await cleanupLeftoverParts({ externalBase: mockBase, io: fakeIo });

    expect(result).toEqual({ deleted: 2, bytes: 10 });
    expect(fs.has(`${mockBase}/v/m_a.mrlv`)).toBe(true);
    expect(fs.has(`${mockBase}/v/m_b.mrlv.part`)).toBe(false);
  });
});

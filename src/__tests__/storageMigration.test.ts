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
  isMigrationBusy,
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

/* ── 8.3.4: the cleanup gates ────────────────────────────────────────── */

describe('the cleanup refuses to run on a set it cannot prove', () => {
  it('is busy while a migration is copying, and touches nothing', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const externalCopy = `${mockBase}/v/m_a.mrlv`;
    // A second candidate keeps a run in flight long enough to overlap.
    seed('b', INTERNAL_VAULT, 1000);

    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowIo: MigrationIo = {
      ...fakeIo,
      async copyChunked(src, part, onChunk) {
        await gate;
        return fakeIo.copyChunked(src, part, onChunk);
      },
    };
    const running = startMigration({
      mode: 'copy-all',
      externalBase: mockBase,
      io: slowIo,
      db: fakeDb,
    });
    for (let i = 0; i < 100 && !isMigrationBusy(); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(isMigrationBusy()).toBe(true);

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.outcome).toBe('busy');
    expect(cleanup.deleted).toBe(0);
    expect(fs.has(a)).toBe(true);
    expect(fs.has(externalCopy)).toBe(true);
    release();
    await running;
    expect(isMigrationBusy()).toBe(false);
  });

  it('is busy while another cleanup is running', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    const first = confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });
    const second = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(second.outcome).toBe('busy');
    expect(second.deleted).toBe(0);
    const done = await first;
    expect(done.outcome).toBe('ok');
    expect(done.deleted).toBe(1);
  });

  it('refuses the whole run when the ledger no longer matches the confirmed snapshot', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    seed('b', INTERNAL_VAULT, 2000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    expect(mockLedger).toHaveLength(2);

    // The user confirmed ONE row; a row appeared (or vanished) before the press.
    const cleanup = await confirmDeleteOldInternalCopies({
      io: fakeIo,
      db: fakeDb,
      expected: { ids: [mockLedger[0].videoId], bytes: mockLedger[0].bytes },
    });

    expect(cleanup.outcome).toBe('changed');
    expect(cleanup.deleted).toBe(0);
    expect(fs.has(a)).toBe(true);
    expect(mockLedger).toHaveLength(2);
  });

  it('runs when the snapshot matches, and only then', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });

    const cleanup = await confirmDeleteOldInternalCopies({
      io: fakeIo,
      db: fakeDb,
      expected: { ids: [mockLedger[0].videoId], bytes: mockLedger[0].bytes },
    });

    expect(cleanup.outcome).toBe('ok');
    expect(cleanup.deleted).toBe(1);
    expect(fs.has(a)).toBe(false);
  });

  it('counts a row recorded twice once, and skips the copy', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    mockLedger = [...mockLedger, { ...mockLedger[0] }];

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(1);
    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'duplicate' }]);
    expect(fs.has(a)).toBe(false);
    // The row is kept ONCE (the second copy was never acted on) so the record
    // still matches the one file that is left.
    expect(mockLedger).toHaveLength(1);
    expect(mockLedger[0].videoId).toBe('a');
  });

  it('skips an internal file that is already gone instead of counting it', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    fs.delete(a);

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.bytes).toBe(0);
    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'internal-missing' }]);
    // The row stays recorded: it needs a look, not a silent drop.
    expect(mockLedger).toHaveLength(1);
  });

  it('skips a row the gate rejects: an empty path, a zero size, a shared root', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const good = mockLedger[0];
    mockLedger = [
      { ...good, videoId: 'empty', oldInternalUri: '' },
      { ...good, videoId: 'zero', bytes: 0 },
      { ...good, videoId: 'shared', oldInternalUri: good.externalUri },
    ];

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.skipped.map((s) => s.reason)).toEqual([
      'unverifiable',
      'unverifiable',
      'unverifiable',
    ]);
    expect(mockLedger).toHaveLength(3);
  });

  it('skips every row when the database cannot say where a video points', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const blindDb: MigrationDb = { ...fakeDb, currentUri: undefined };

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: blindDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'unverifiable' }]);
    expect(fs.has(a)).toBe(true);
  });

  it('reports the bytes the internal file actually had, not the recorded size', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const actual = fs.get(a)?.length ?? 0;

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.bytes).toBe(actual);
  });

  it('rewrites the ledger after every deletion, so a crash cannot resurrect a deleted row', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    seed('b', INTERNAL_VAULT, 2000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const saved: unknown[][] = [];
    const spyDb: MigrationDb = {
      ...fakeDb,
      async saveLedger(entries) {
        saved.push(entries.map((e) => e.videoId));
        await fakeDb.saveLedger(entries);
      },
    };

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: spyDb });

    expect(cleanup.deleted).toBe(2);
    // One write per deletion (each holding only what is still there) plus the
    // final write of what was kept.
    expect(saved.length).toBe(3);
    expect(saved[0]).toHaveLength(1);
    expect(saved[1]).toHaveLength(0);
    expect(saved[2]).toHaveLength(0);
  });

  it('stops and says so when the ledger cannot be written after a deletion', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    seed('b', INTERNAL_VAULT, 2000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const brokenDb: MigrationDb = {
      ...fakeDb,
      async saveLedger() {
        throw new Error('disk is full');
      },
    };

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: brokenDb });

    expect(cleanup.outcome).toBe('ledger-write-failed');
    expect(cleanup.deleted).toBe(1);
    // It stopped instead of deleting more than it could record.
    expect(mockLedger).toHaveLength(2);
  });

  it('answers «remaining unknown» instead of zero when the count cannot be taken', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const noCountDb: MigrationDb = {
      ...fakeDb,
      async listCandidates() {
        throw new Error('database is locked');
      },
    };

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: noCountDb });

    expect(cleanup.deleted).toBe(1);
    expect(cleanup.remaining).toBe(-1);
    // An unknown count must never be recorded as «finished».
    expect(mockState.status).not.toBe('done');
  });

  it('says «unreadable» instead of «nothing to do» when the ledger cannot be read', async () => {
    const unreadableDb: MigrationDb = {
      ...fakeDb,
      async getLedger() {
        throw new Error('corrupt');
      },
    };

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: unreadableDb });

    expect(cleanup.outcome).toBe('unreadable');
    expect(cleanup.deleted).toBe(0);
  });

  it('a dropped row does not turn every run into «changed»', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const good = { ...mockLedger[0] };
    // The tolerant reader would hand back a row with no paths at all.
    mockLedger = [good, { videoId: 'broken', oldInternalUri: '', externalUri: '', bytes: 0 }];

    const cleanup = await confirmDeleteOldInternalCopies({
      io: fakeIo,
      db: fakeDb,
      expected: { ids: [good.videoId], bytes: good.bytes },
    });

    expect(cleanup.outcome).toBe('ok');
    expect(cleanup.deleted).toBe(1);
    expect(cleanup.skipped).toEqual([{ videoId: 'broken', reason: 'unverifiable' }]);
    expect(fs.has(a)).toBe(false);
    // The row that could not be proven is kept, not dropped from the record.
    expect(mockLedger.map((entry) => entry.videoId)).toContain('broken');
  });

  it('refuses the run when a different row now stands in the confirmed one', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    seed('b', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const [first] = mockLedger;

    const cleanup = await confirmDeleteOldInternalCopies({
      io: fakeIo,
      db: fakeDb,
      // Same count and same total size, different identity.
      expected: { ids: ['somebody-else'], bytes: first.bytes },
    });

    expect(cleanup.outcome).toBe('changed');
    expect(cleanup.deleted).toBe(0);
  });

  it('skips an internal path that is not inside the app sandbox', async () => {
    const a = seed('a', INTERNAL_VAULT, 1000);
    await runMigration({ mode: 'copy-all', externalBase: mockBase, io: fakeIo, db: fakeDb });
    const outside = 'file:///storage/emulated/0/DCIM/Camera/IMG_0001.mp4';
    fs.set(outside, new Uint8Array(4));
    mockLedger = [{ ...mockLedger[0], oldInternalUri: outside }];

    const cleanup = await confirmDeleteOldInternalCopies({ io: fakeIo, db: fakeDb });

    expect(cleanup.deleted).toBe(0);
    expect(cleanup.skipped).toEqual([{ videoId: 'a', reason: 'unverifiable' }]);
    expect(fs.has(outside)).toBe(true);
    expect(fs.has(a)).toBe(true);
  });

  it('never starts a second migration while one is running', async () => {
    seed('a', INTERNAL_VAULT, 1000);
    seed('b', INTERNAL_VAULT, 1000);
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowIo: MigrationIo = {
      ...fakeIo,
      async copyChunked(src, part, onChunk) {
        await gate;
        return fakeIo.copyChunked(src, part, onChunk);
      },
    };

    const first = startMigration({ mode: 'copy-all', externalBase: mockBase, io: slowIo, db: fakeDb });
    const second = await startMigration({ mode: 'copy-all', externalBase: mockBase, io: slowIo, db: fakeDb });

    expect(second.ok).toBe(false);
    if (second.ok) {
      throw new Error('unreachable');
    }
    expect(second.reason).toBe('busy');
    release();
    const done = await first;
    expect(done.ok).toBe(true);
  });
});

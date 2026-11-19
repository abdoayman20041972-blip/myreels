import { purgeLegacyDownloads } from '../services/legacyDownloadRemoval';
import { runMigrations } from '../data/migrations';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';

/**
 * Audit F-01 regression proofs — the REAL service over REAL SQLite
 * (node:sqlite, FK ON — the device posture) with a fake expo-file-system.
 *
 * The pre-fix purge deleted EVERY row with folder_id='downloads'. But hiding
 * a download (or marking it app-only) moves the FILE into myreels-vault /
 * myreels-private while deliberately KEEPING folder_id — so the boot purge
 * destroyed those rows, and the orphan sweep then deleted the vault file.
 * Silent, permanent loss of the user's hidden media on the first v6.x boot.
 */

// The real DB, injected through the mocked ../data/db module.
const mockDbRef: { current: RealSqliteDb | null } = { current: null };
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockDbRef.current),
}));

// Fake FS: tracks the dead feature's directories so the wipe is observable.
// (mock-prefixed: jest.mock factories may only reference such variables.)
const mockWipedDirs: string[] = [];
const mockExistingDirs = new Set<string>();
jest.mock('expo-file-system', () => ({
  Directory: class {
    path: string;
    constructor(a: string, b?: string) {
      this.path = b == null ? a : `${a}/${b}`;
    }
    get exists() {
      return mockExistingDirs.has(this.path);
    }
    delete() {
      mockExistingDirs.delete(this.path);
      mockWipedDirs.push(this.path);
    }
  },
  Paths: { document: '/data/files' },
}));

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../services/privateStore', () => ({
  privateDirIfExisting: jest.fn(() => null),
}));

const LEGACY_DIRS = [
  '/data/files/myreels-downloads',
  '/data/files/myreels-download-cache',
  '/data/files/myreels-download-tmp',
];

type Fixture = {
  id: string;
  uri: string;
  folder_id?: string;
  storage?: 'gallery' | 'private';
  is_hidden?: 0 | 1;
  is_private?: 0 | 1;
};

async function insertFolder(id: string): Promise<void> {
  await mockDbRef.current!.runAsync(
    `INSERT INTO folders (id, album_title, display_name, created_at) VALUES (?, ?, ?, 1)`,
    [id, id, id],
  );
}

async function insertVideo(v: Fixture): Promise<void> {
  await mockDbRef.current!.runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at,
       added_to_library_at, storage, is_hidden, is_private)
     VALUES (?, ?, ?, ?, 1000, 1, 1, ?, ?, ?)`,
    [v.id, v.uri, `${v.id}.mp4`, v.folder_id ?? 'downloads', v.storage ?? 'private', v.is_hidden ?? 0, v.is_private ?? 0],
  );
}

async function videoIds(): Promise<string[]> {
  const rows = await mockDbRef.current!.getAllAsync<{ id: string }>(
    'SELECT id FROM videos ORDER BY id',
  );
  return rows.map((r) => String(r.id));
}

async function folderExists(id: string): Promise<boolean> {
  const row = await mockDbRef.current!.getFirstAsync<{ id: string }>(
    'SELECT id FROM folders WHERE id = ?',
    [id],
  );
  return row != null;
}

describe('purgeLegacyDownloads (real service + real SQLite)', () => {
  let db: RealSqliteDb;

  beforeEach(async () => {
    db = await openTestDb();
    mockDbRef.current = db;
    await runMigrations(db); // full v7 schema, FK ON (v5 seed creates 'unsorted')
    await insertFolder('downloads');
    await insertFolder('cam');
    mockExistingDirs.clear();
    mockWipedDirs.length = 0;
    for (const dir of LEGACY_DIRS) {
      mockExistingDirs.add(dir);
    }
  });

  afterEach(() => {
    db.close();
    mockDbRef.current = null;
  });

  it('F-01: a HIDDEN download survives — its file lives in the vault, not the downloads dir', async () => {
    await insertVideo({
      id: 'h1',
      uri: 'file:///data/files/myreels-vault/h1.mp4',
      is_hidden: 1,
    });
    await insertVideo({
      id: 'd1',
      uri: 'file:///data/files/myreels-downloads/d1.mp4',
    });

    const removed = await purgeLegacyDownloads();

    // Pre-fix: removed was 2 — the hidden row was destroyed with the legacy
    // one and the orphan sweep then deleted the vault file.
    expect(removed).toBe(1);
    expect(await videoIds()).toEqual(['h1']);
  });

  it('F-01: an app-only download moved to myreels-private survives', async () => {
    await insertVideo({
      id: 'p1',
      uri: 'file:///data/files/myreels-private/p1.mp4',
      is_private: 1,
    });
    await insertVideo({
      id: 'd1',
      uri: 'file:///data/files/myreels-downloads/d1.mp4',
    });

    const removed = await purgeLegacyDownloads();

    expect(removed).toBe(1);
    expect(await videoIds()).toEqual(['p1']);
  });

  it('F-01: mixed library — no FK crash and the downloads folder row survives while a survivor references it', async () => {
    await insertVideo({
      id: 'h1',
      uri: 'file:///data/files/myreels-vault/h1.mp4',
      is_hidden: 1,
    });
    await insertVideo({
      id: 'd1',
      uri: 'file:///data/files/myreels-downloads/d1.mp4',
    });
    await insertVideo({
      id: 'g1',
      uri: 'content://media/123',
      folder_id: 'cam',
      storage: 'gallery',
    });

    // With row-scoping but a naive folder delete this would reject with
    // FOREIGN KEY constraint failed (h1 still references the folder).
    const removed = await purgeLegacyDownloads();

    expect(removed).toBe(1);
    expect(await videoIds()).toEqual(['g1', 'h1']);
    expect(await folderExists('downloads')).toBe(true);
  });

  it('happy path: legacy rows are purged, directories wiped, folder row reclaimed — and it is idempotent', async () => {
    await insertVideo({ id: 'd1', uri: 'file:///data/files/myreels-downloads/d1.mp4' });
    await insertVideo({ id: 'd2', uri: 'file:///data/files/myreels-downloads/d2.mp4' });

    const removed = await purgeLegacyDownloads();

    expect(removed).toBe(2);
    expect(await videoIds()).toEqual([]);
    expect(await folderExists('downloads')).toBe(false);
    expect(mockWipedDirs).toEqual(expect.arrayContaining(LEGACY_DIRS));

    // Nothing left to do on the next boot.
    expect(await purgeLegacyDownloads()).toBe(0);
  });

  it('F-04: orphan watch_events are swept by the boot purge, survivors\' events stay', async () => {
    await insertVideo({
      id: 'h1',
      uri: 'file:///data/files/myreels-vault/h1.mp4',
      is_hidden: 1,
    });
    await insertVideo({
      id: 'd1',
      uri: 'file:///data/files/myreels-downloads/d1.mp4',
    });
    // d1 has watch history (will orphan when its row is purged); h1's must
    // survive — it is the survivor's own stats.
    const db = mockDbRef.current!;
    await db.runAsync(
      `INSERT INTO watch_events (video_id, watched_ms, occurred_at) VALUES ('d1', 500, 1)`,
    );
    await db.runAsync(
      `INSERT INTO watch_events (video_id, watched_ms, occurred_at) VALUES ('h1', 700, 2)`,
    );

    await purgeLegacyDownloads();

    const events = await db.getAllAsync<{ video_id: string }>(
      'SELECT video_id FROM watch_events ORDER BY video_id',
    );
    // Pre-wiring: the orphaned d1 event stayed forever (watch_events has no
    // FK; the pruner existed but nothing ever called it).
    expect(events.map((e) => String(e.video_id))).toEqual(['h1']);
  });
});

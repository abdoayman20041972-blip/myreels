import {
  runMigrations,
  MIGRATION_V1_STATEMENTS,
  MIGRATION_V2_STATEMENTS,
  MIGRATION_V3_STATEMENTS,
  MIGRATION_V4_STATEMENTS,
  MIGRATION_V5_STATEMENTS,
  MIGRATION_V6_STATEMENTS,
  MIGRATION_V7_STATEMENTS,
  CURRENT_DB_VERSION,
} from '../data/migrations';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';

/**
 * Audit F-02 / F-03 regression proofs — the migration runner against REAL
 * SQLite with PRAGMA foreign_keys=ON (the exact device posture of
 * src/data/db.ts). The old statement-by-statement runner was not
 * transactional: a process death between a version's statements and its
 * PRAGMA bump left a half-applied version whose re-run died forever on
 * `duplicate column name`, and v5's UPDATE could FOREIGN KEY-fail whenever
 * the 'unsorted' folder row had never been created by a sync. All three
 * shapes are proven here (they failed against the pre-fix code).
 */

const ALL_VERSIONS: readonly (readonly string[])[] = [
  MIGRATION_V1_STATEMENTS,
  MIGRATION_V2_STATEMENTS,
  MIGRATION_V3_STATEMENTS,
  MIGRATION_V4_STATEMENTS,
  MIGRATION_V5_STATEMENTS,
  MIGRATION_V6_STATEMENTS,
  MIGRATION_V7_STATEMENTS,
];

/** Boots an empty DB to exactly `version` the way the OLD runner did —
 * statement-by-statement, version pragma last, no transaction. Used to
 * build the "the process died right here" pre-states. */
async function bootToVersion(db: RealSqliteDb, version: number): Promise<void> {
  for (let v = 1; v <= version; v += 1) {
    for (const statement of ALL_VERSIONS[v - 1]) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = ${v}`);
  }
}

/** The ALTER TABLE statement of a version (order-agnostic lookup, so the
 * v5 FK seed shifting indices cannot break the crash simulation). */
function alterOf(version: number): string {
  const statement = ALL_VERSIONS[version - 1].find((s) => /^ALTER TABLE/i.test(s));
  if (!statement) {
    throw new Error(`version ${version} has no ALTER TABLE statement`);
  }
  return statement;
}

async function userVersion(db: RealSqliteDb): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

describe('migrations against real SQLite (FK ON)', () => {
  let db: RealSqliteDb;

  beforeEach(async () => {
    db = await openTestDb();
  });

  afterEach(() => {
    db.close();
  });

  it('fresh DB replays every version to the latest with all tables present', async () => {
    await runMigrations(db);

    expect(await userVersion(db)).toBe(CURRENT_DB_VERSION);
    for (const table of [
      'folders',
      'videos',
      'comments',
      'settings',
      'watch_events',
      'user_folders',
      'user_folder_items',
    ]) {
      const row = await db.getFirstAsync<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`,
        [table],
      );
      expect(row?.name).toBe(table);
    }
  });

  it('F-02: a crash mid-v5 (ALTER applied, version still 4) heals instead of bricking', async () => {
    await bootToVersion(db, 4);
    // The old build died right after v5's ALTER, before the pragma bump.
    await db.execAsync(alterOf(5));

    // Pre-fix this re-ran the ALTER and rejected with
    // "duplicate column name: is_private" — forever, on every boot.
    await expect(runMigrations(db)).resolves.toBeUndefined();
    expect(await userVersion(db)).toBe(CURRENT_DB_VERSION);
  });

  it('F-02: a crash mid-v2 (ALTER applied, version still 1) heals as well', async () => {
    await bootToVersion(db, 1);
    await db.execAsync(alterOf(2));

    await expect(runMigrations(db)).resolves.toBeUndefined();
    expect(await userVersion(db)).toBe(CURRENT_DB_VERSION);
  });

  it('F-03: v4 -> v5 upgrade with private rows but NO unsorted folder row survives the FK', async () => {
    await bootToVersion(db, 4);
    // The landmine fixture: a v2.5-style private-folder row that v5's UPDATE
    // matches, while the 'unsorted' folder row never existed (no sync ran).
    await db.runAsync(
      `INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('private', 'Private', 'Private', 1)`,
    );
    await db.runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage)
       VALUES ('p1', 'file:///data/p1.mp4', 'p1.mp4', 'private', 1000, 1, 1, 'private')`,
    );

    // Pre-fix: FOREIGN KEY constraint failed (UPDATE targets 'unsorted',
    // which only a gallery sync ever created).
    await expect(runMigrations(db)).resolves.toBeUndefined();

    const moved = await db.getFirstAsync<{
      is_private: number;
      folder_id: string;
    }>(`SELECT is_private, folder_id FROM videos WHERE id = 'p1'`);
    expect(moved).toEqual({ is_private: 1, folder_id: 'unsorted' });
    const unsorted = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM folders WHERE id = 'unsorted'`,
    );
    expect(unsorted?.id).toBe('unsorted');
  });

  it('a statement error inside a version rolls the whole version back (no half-state)', async () => {
    await bootToVersion(db, 4);
    // Sabotage: make v5's UPDATE impossible to satisfy by pre-creating the
    // is_private column WITHOUT the seed row the fix inserts — no, simpler:
    // break one statement with a syntax bomb via a monkey-patched execAsync.
    const originalExec = db.execAsync.bind(db);
    let updateSeen = false;
    (db as unknown as { execAsync: typeof db.execAsync }).execAsync = async (sql: string) => {
      if (/^UPDATE videos SET is_private/i.test(sql)) {
        updateSeen = true;
        throw new Error('simulated disk-full mid-migration');
      }
      return originalExec(sql);
    };

    await expect(runMigrations(db)).rejects.toThrow('simulated disk-full mid-migration');
    expect(updateSeen).toBe(true);
    // The version pragma was NOT bumped and v5's ALTER was rolled back —
    // the DB is still a clean v4, so the next boot retries the whole thing.
    expect(await userVersion(db)).toBe(4);
    const column = await db.getFirstAsync<{ name: string }>(
      `SELECT name FROM pragma_table_info('videos') WHERE name = 'is_private'`,
    );
    expect(column).toBeNull();
  });
});

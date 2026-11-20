import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Real-SQLite driver for jest, backed by node:sqlite (:memory:).
 *
 * Why this exists (audit finding): every repo/service test used to mock the
 * db object, so NO real SQL ever executed anywhere in the suite — the whole
 * data/ layer was 0 % covered. node:sqlite is the same engine family
 * expo-sqlite ships on Android, so DDL, FOREIGN KEY enforcement and
 * transaction/rollback semantics are faithful for the integration tests.
 *
 * The wrapper mirrors exactly the async surface the app code uses
 * (execAsync / runAsync with .changes / getFirstAsync / getAllAsync /
 * withTransactionAsync) and enforces PRAGMA foreign_keys=ON like
 * src/data/db.ts does on device.
 */

/** The value shapes SQLite bindings accept (what the repos ever pass). */
type BindValue = null | number | bigint | string | Uint8Array;

export type RealSqliteDb = SQLiteDatabase & { close(): void };

export async function openTestDb(): Promise<RealSqliteDb> {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');

  const wrapped = {
    execAsync: async (sql: string): Promise<void> => {
      db.exec(sql);
    },
    runAsync: async (sql: string, params: readonly BindValue[] = []) => {
      const stmt = db.prepare(sql);
      const info = stmt.run(...params);
      // node:sqlite spells it `lastInsertRowid`; expo-sqlite — the surface
      // this helper mirrors — uses `lastInsertRowId`. Expose BOTH so repo
      // code compiled against the expo types behaves identically here
      // (part-2 audit fix: commentsRepo.addComment reads the expo spelling
      // and used to receive undefined).
      return {
        changes: Number(info.changes),
        lastInsertRowId: info.lastInsertRowid,
        lastInsertRowid: info.lastInsertRowid,
      };
    },
    getFirstAsync: async <T = unknown>(
      sql: string,
      params: readonly BindValue[] = [],
    ): Promise<T | null> => {
      const stmt = db.prepare(sql);
      const row = stmt.get(...params);
      return (row ?? null) as T | null;
    },
    getAllAsync: async <T = unknown>(
      sql: string,
      params: readonly BindValue[] = [],
    ): Promise<T[]> => {
      const stmt = db.prepare(sql);
      return stmt.all(...params) as T[];
    },
    withTransactionAsync: async (fn: () => Promise<void>): Promise<void> => {
      db.exec('BEGIN');
      try {
        await fn();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: (): void => {
      db.close();
    },
  };

  // One deliberate, documented bridge cast: the object above satisfies the
  // expo-sqlite async surface structurally, but statement/result types differ
  // between node:sqlite and expo-sqlite, so a direct type relation is not
  // expressible without lying somewhere. Keep ALL casting in this file.
  return wrapped as unknown as RealSqliteDb;
}

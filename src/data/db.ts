import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { runMigrations } from './migrations';

/**
 * Single shared SQLite connection with WAL + FK enforced (plan 4).
 */
let dbPromise: Promise<SQLiteDatabase> | null = null;

export function openDatabase(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await openDatabaseAsync('myreels.db');
      await db.execAsync('PRAGMA journal_mode=WAL;');
      await db.execAsync('PRAGMA foreign_keys=ON;');
      await runMigrations(db);
      return db;
    })();
  }
  return dbPromise;
}

/** Returns the opened database; throws if openDatabase was never called. */
export function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    throw new Error('Database not opened yet. Call openDatabase() first.');
  }
  return dbPromise;
}

/** Test-only helper to reset the singleton. */
export function resetDatabaseSingleton(): void {
  dbPromise = null;
}

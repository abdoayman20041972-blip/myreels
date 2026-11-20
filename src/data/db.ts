import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { runMigrations } from './migrations';

/**
 * Single shared SQLite connection with WAL + FK enforced (plan 4).
 */
let dbPromise: Promise<SQLiteDatabase> | null = null;

export function openDatabase(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    const attempt: Promise<SQLiteDatabase> = (async () => {
      const db = await openDatabaseAsync('myreels.db');
      await db.execAsync('PRAGMA journal_mode=WAL;');
      await db.execAsync('PRAGMA foreign_keys=ON;');
      await runMigrations(db);
      return db;
    })();
    // Comprehensive-audit finding 4.2 — never cache a REJECTED promise: a
    // transient failure (disk busy, an interrupted WAL recovery, a one-off
    // migration error) used to leave the rejected promise in dbPromise for
    // the whole session, so every later openDatabase() re-threw the SAME
    // stale rejection instead of retrying the open. Clearing the slot on
    // failure lets the next call start a fresh attempt; a SUCCESS is still
    // cached exactly as before (one connection per session).
    dbPromise = attempt.catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

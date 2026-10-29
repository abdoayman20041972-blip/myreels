import type { SQLiteDatabase } from 'expo-sqlite';
import { MIGRATION_V1_STATEMENTS, CURRENT_DB_VERSION, runMigrations } from '../data/migrations';

function makeDb(initialVersion: number): {
  db: SQLiteDatabase;
  executed: string[];
  setVersion: (v: number) => void;
} {
  const executed: string[] = [];
  let version = initialVersion;
  const db = {
    getFirstAsync: jest.fn(async () => ({ user_version: version })),
    execAsync: jest.fn(async (sql: string) => {
      executed.push(sql);
      const match = /PRAGMA user_version = (\d+)/.exec(sql);
      if (match) {
        version = Number(match[1]);
      }
    }),
  } as unknown as SQLiteDatabase;
  return { db, executed, setVersion: (v: number) => (version = v) };
}

describe('migrations', () => {
  it('fresh DB reaches v1 with all statements applied', async () => {
    const { db, executed } = makeDb(0);
    await runMigrations(db);
    expect(executed).toContain(`PRAGMA user_version = ${CURRENT_DB_VERSION}`);
    for (const statement of MIGRATION_V1_STATEMENTS) {
      expect(executed).toContain(statement);
    }
  });

  it('re-running on v1 is idempotent (no statements executed)', async () => {
    const { db, executed } = makeDb(1);
    await runMigrations(db);
    expect(executed).toHaveLength(0);
  });

  it('newer DB version is left untouched (no downgrade)', async () => {
    const { db, executed } = makeDb(CURRENT_DB_VERSION + 5);
    await runMigrations(db);
    expect(executed).toHaveLength(0);
  });
});

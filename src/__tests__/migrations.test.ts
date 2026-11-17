import type { SQLiteDatabase } from 'expo-sqlite';
import {
  MIGRATION_V1_STATEMENTS,
  MIGRATION_V2_STATEMENTS,
  MIGRATION_V3_STATEMENTS,
  MIGRATION_V4_STATEMENTS,
  MIGRATION_V5_STATEMENTS,
  MIGRATION_V6_STATEMENTS,
  MIGRATION_V7_STATEMENTS,
  CURRENT_DB_VERSION,
  runMigrations,
} from '../data/migrations';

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
  it('fresh DB reaches the latest version with all statements applied', async () => {
    const { db, executed } = makeDb(0);
    await runMigrations(db);
    expect(executed).toContain(`PRAGMA user_version = ${CURRENT_DB_VERSION}`);
    for (const statement of MIGRATION_V1_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    for (const statement of MIGRATION_V2_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    for (const statement of MIGRATION_V3_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    for (const statement of MIGRATION_V4_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    for (const statement of MIGRATION_V5_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    for (const statement of MIGRATION_V6_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    for (const statement of MIGRATION_V7_STATEMENTS) {
      expect(executed).toContain(statement);
    }
  });

  it('v1 DB upgrades to v2 (custom-speed flag column + back-fill)', async () => {
    const { db, executed } = makeDb(1);
    await runMigrations(db);
    // v1 statements are NOT re-run (IF NOT EXISTS would mask a regression)
    for (const statement of MIGRATION_V1_STATEMENTS) {
      expect(executed).not.toContain(statement);
    }
    for (const statement of MIGRATION_V2_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    expect(executed).toContain(`PRAGMA user_version = 2`);
  });

  it('v2 DB upgrades to v3 (hidden-folder flag column + index)', async () => {
    const { db, executed } = makeDb(2);
    await runMigrations(db);
    for (const statement of MIGRATION_V1_STATEMENTS) {
      expect(executed).not.toContain(statement);
    }
    for (const statement of MIGRATION_V2_STATEMENTS) {
      expect(executed).not.toContain(statement);
    }
    for (const statement of MIGRATION_V3_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    expect(executed).toContain(`PRAGMA user_version = 3`);
  });

  it('v3 DB upgrades to v4 (private-storage column + index)', async () => {
    const { db, executed } = makeDb(3);
    await runMigrations(db);
    for (const statement of MIGRATION_V1_STATEMENTS) {
      expect(executed).not.toContain(statement);
    }
    for (const statement of MIGRATION_V4_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    expect(executed).toContain(`PRAGMA user_version = 4`);
  });

  it('v4 DB upgrades to v5 (app-only flag column + legacy private-folder rows)', async () => {
    const { db, executed } = makeDb(4);
    await runMigrations(db);
    for (const statement of MIGRATION_V4_STATEMENTS) {
      expect(executed).not.toContain(statement);
    }
    for (const statement of MIGRATION_V5_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    expect(executed).toContain(`PRAGMA user_version = 5`);
  });

  it('v5 DB upgrades to v6 (custom_name column + watch_events table + indexes)', async () => {
    const { db, executed } = makeDb(5);
    await runMigrations(db);
    for (const statement of MIGRATION_V5_STATEMENTS) {
      expect(executed).not.toContain(statement);
    }
    for (const statement of MIGRATION_V6_STATEMENTS) {
      expect(executed).toContain(statement);
    }
    expect(executed).toContain(`PRAGMA user_version = 6`);
  });

  it('re-running on the latest version is idempotent (no statements executed)', async () => {
    const { db, executed } = makeDb(CURRENT_DB_VERSION);
    await runMigrations(db);
    expect(executed).toHaveLength(0);
  });

  it('newer DB version is left untouched (no downgrade)', async () => {
    const { db, executed } = makeDb(CURRENT_DB_VERSION + 5);
    await runMigrations(db);
    expect(executed).toHaveLength(0);
  });
});

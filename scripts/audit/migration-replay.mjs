#!/usr/bin/env node
/**
 * Audit tool (F-02/F-03 evidence): standalone migration-hazard replay against
 * REAL SQLite (node:sqlite, FK ON). Uses Node's native type stripping to
 * import the REAL statement constants and the REAL runner from the TS source.
 *
 * Cases:
 *  1. Fresh empty DB -> real runner -> must reach CURRENT_DB_VERSION.
 *  2. PRE-FIX SHAPE: the old statement-by-statement runner (no transaction,
 *     re-run from the top of the version) after a crash mid-v5 -> duplicate
 *     column brick. Reproduced here by applying the version's statements
 *     without the runner, then re-applying them the old way.
 *  3. PRE-FIX SHAPE: v5 without the leading unsorted seed (the historical
 *     statement order) under FK ON -> FOREIGN KEY violation.
 *  4. HEAL CHECK: crash mid-v5 state, then the REAL runner -> completes.
 *
 * Usage: node scripts/audit/migration-replay.mjs
 */
import { DatabaseSync } from 'node:sqlite';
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
} from '../../src/data/migrations.ts';

const ALL = [
  MIGRATION_V1_STATEMENTS, MIGRATION_V2_STATEMENTS, MIGRATION_V3_STATEMENTS,
  MIGRATION_V4_STATEMENTS, MIGRATION_V5_STATEMENTS, MIGRATION_V6_STATEMENTS,
  MIGRATION_V7_STATEMENTS,
];

function freshDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  return db;
}

function wrap(db) {
  return {
    execAsync: async (sql) => db.exec(sql),
    getFirstAsync: async (sql) => db.prepare(sql).get() ?? null,
    runAsync: async (sql, params = []) => db.prepare(sql).run(...params),
    getAllAsync: async (sql, params = []) => db.prepare(sql).all(...params),
  };
}

function bootTo(db, version, { skipSeed = false } = {}) {
  for (let v = 1; v <= version; v += 1) {
    let statements = ALL[v - 1];
    if (v === 5 && skipSeed) {
      statements = statements.filter((s) => !/^INSERT OR IGNORE INTO folders/.test(s));
    }
    for (const s of statements) db.exec(s);
    db.exec(`PRAGMA user_version = ${v}`);
  }
}

function userVersion(db) {
  return db.prepare('PRAGMA user_version').get().user_version;
}

let failures = 0;
function report(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

// 1. Fresh replay through the real runner.
{
  const db = freshDb();
  try {
    await runMigrations(wrap(db));
    report('fresh DB reaches latest via real runner', userVersion(db) === CURRENT_DB_VERSION,
      `user_version=${userVersion(db)}`);
  } catch (e) {
    report('fresh DB reaches latest via real runner', false, e.message);
  }
}

// 2. PRE-FIX SHAPE: old runner semantics after a crash mid-v5.
{
  const db = freshDb();
  bootTo(db, 4);
  db.exec(MIGRATION_V5_STATEMENTS.find((s) => /^ALTER TABLE/i.test(s))); // crash point
  try {
    // The old runner re-ran the whole version from the top, outside a tx.
    for (const s of MIGRATION_V5_STATEMENTS) db.exec(s);
    report('pre-fix shape: crash mid-v5 re-run bricks (duplicate column)', false,
      're-run unexpectedly succeeded');
  } catch (e) {
    report('pre-fix shape: crash mid-v5 re-run bricks (duplicate column)', true, e.message);
  }
}

// 3. PRE-FIX SHAPE: v5 without the unsorted seed under FK ON.
{
  const db = freshDb();
  bootTo(db, 4, { skipSeed: true });
  db.exec(`INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('private', 'P', 'P', 1)`);
  db.exec(`INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage)
           VALUES ('p1', 'file:///x/p1.mp4', 'p1.mp4', 'private', 1000, 1, 1, 'private')`);
  try {
    // Apply v5 statements EXCEPT the seed (the historical order).
    for (const s of MIGRATION_V5_STATEMENTS.filter((x) => !/^INSERT OR IGNORE INTO folders/.test(x))) {
      db.exec(s);
    }
    report('pre-fix shape: v5 without seed FK-fails', false, 'unexpectedly succeeded');
  } catch (e) {
    report('pre-fix shape: v5 without seed FK-fails', true, e.message);
  }
}

// 4. HEAL CHECK: crash mid-v5 state, then the REAL runner.
{
  const db = freshDb();
  bootTo(db, 4);
  db.exec(MIGRATION_V5_STATEMENTS.find((s) => /^ALTER TABLE/i.test(s))); // crash point
  try {
    await runMigrations(wrap(db));
    report('heal: real runner completes a half-applied v5',
      userVersion(db) === CURRENT_DB_VERSION, `user_version=${userVersion(db)}`);
  } catch (e) {
    report('heal: real runner completes a half-applied v5', false, e.message);
  }
}

console.log(failures === 0
  ? '\nAll replay cases behaved as documented.'
  : `\n${failures} case(s) diverged from the documented behavior.`);
process.exit(failures === 0 ? 0 : 1);

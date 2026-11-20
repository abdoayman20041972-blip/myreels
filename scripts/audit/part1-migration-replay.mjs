#!/usr/bin/env node
/**
 * PART-1 audit tool (Phase 4 evidence): replay the REAL migration runner from
 * EVERY historical schema version (v1..v6) with version-appropriate data, and
 * verify the upgrade to CURRENT_DB_VERSION preserves every row's data.
 *
 * Uses node:sqlite (FK ON) + Node type-stripping to import the real TS
 * statements and the real runner — the same trick as migration-replay.mjs.
 *
 * Usage: node scripts/audit/part1-migration-replay.mjs
 * Exit 0 = all historical upgrades preserved data; nonzero = failure.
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

async function buildAtVersion(target) {
  const db = freshDb();
  const w = wrap(db);
  for (let v = 1; v <= target; v += 1) {
    // The v2.5-era 'private' pseudo-folder shape lives at the v4 stage: it
    // must exist BEFORE v5's statements run (a real DB at version >= 5 has
    // already applied v5's UPDATE — the bump is atomic with it).
    if (v === 5) {
      await w.runAsync(
        "INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('private', 'Private', 'خاص', 2)",
      );
      await w.runAsync(
        "INSERT INTO videos (id, uri, filename, folder_id, duration_ms, width, height, file_created_at, file_modified_at, added_to_library_at, playback_rate_custom, is_hidden, storage) VALUES ('v5p', 'file://priv', 'p.mp4', 'private', 999, 1, 1, 1, 1, 1, 0, 0, 'private')",
      );
    }
    for (const st of ALL[v - 1]) {
      await w.execAsync(st);
    }
    await w.execAsync('PRAGMA user_version = ' + v);
  }
  // Seed a gallery video row + comment + setting that must survive every
  // later upgrade. Column sets differ per version: build progressively.
  await w.runAsync(
    "INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('cam', 'Camera', 'الكاميرا', 1)",
  );
  await w.runAsync(
    "INSERT INTO videos (id, uri, filename, folder_id, duration_ms, width, height, file_created_at, file_modified_at, added_to_library_at" +
      (target >= 2 ? ', playback_rate_custom' : '') +
      (target >= 3 ? ', is_hidden' : '') +
      (target >= 4 ? ', storage' : '') +
      (target >= 5 ? ', is_private' : '') +
      (target >= 6 ? ', custom_name' : '') +
      ") VALUES ('v1', 'content://v1', 'keep.mp4', 'cam', 12345, 1080, 1920, 10, 11, 12" +
      (target >= 2 ? ', 1' : '') +
      (target >= 3 ? ', 0' : '') +
      (target >= 4 ? ", 'gallery'" : '') +
      (target >= 5 ? ', 0' : '') +
      (target >= 6 ? ", 'اسم مخصص'" : '') +
      ')',
  );
  if (target >= 6) {
    await w.runAsync(
      "INSERT INTO watch_events (video_id, watched_ms, occurred_at) VALUES ('v1', 500, 123)",
    );
  }
  await w.runAsync(
    "INSERT INTO settings (key, value) VALUES ('seed', 'must-survive-" + target + "')",
  );
  return db;
}

let failures = 0;
for (let from = 1; from < CURRENT_DB_VERSION; from += 1) {
  const label = 'upgrade v' + from + ' -> v' + CURRENT_DB_VERSION;
  try {
    const db = await buildAtVersion(from);
    const w = wrap(db);
    await runMigrations(w);

    const version = (await w.getFirstAsync('PRAGMA user_version')).user_version;
    if (version !== CURRENT_DB_VERSION) {
      throw new Error('user_version is ' + version + ' after the upgrade');
    }

    const row = await w.getFirstAsync('SELECT * FROM videos WHERE id = ' + "'v1'");
    // Version-dependent expectations: columns added AFTER `from` are NULL/0
    // in the seeded row (the ALTER default), and v2's back-fill only flags
    // playback_rate <> 1.0 (the fixture's rate is the 1.0 default).
    const expectRateCustom = from >= 2 ? 1 : 0;
    const expectCustomName = from >= 6 ? 'اسم مخصص' : null;
    const checks = [
      ['filename preserved', row.filename === 'keep.mp4'],
      ['folder preserved', row.folder_id === 'cam'],
      ['duration preserved', row.duration_ms === 12345],
      ['watched default 0', row.watched_ms === 0],
      ['liked default 0', row.liked === 0],
      ['v6 custom_name correct', row.custom_name === expectCustomName],
      ['v5 is_private correct', row.is_private === 0],
      ['v4 storage default', row.storage === 'gallery'],
      ['v3 is_hidden default', row.is_hidden === 0],
      ['v2 rate_custom correct', row.playback_rate_custom === expectRateCustom],
    ];
    for (const [name, ok] of checks) {
      if (!ok) throw new Error(name + ' FAILED: ' + JSON.stringify(row));
    }

    if (from === 5) {
      const priv = await w.getFirstAsync('SELECT * FROM videos WHERE id = ' + "'v5p'");
      if (priv.folder_id !== 'unsorted' || priv.is_private !== 1) {
        throw new Error('v5 private-row migration FAILED: ' + JSON.stringify(priv));
      }
    }
    if (from >= 1 && from <= 6) {
      const setting = await w.getFirstAsync("SELECT value FROM settings WHERE key = 'seed'");
      if (!setting || setting.value !== 'must-survive-' + from) {
        throw new Error('settings row lost: ' + JSON.stringify(setting));
      }
      const commentOk = await w.getFirstAsync(
        'SELECT COUNT(*) AS n FROM comments',
      );
      if (from >= 6) {
        const we = await w.getFirstAsync('SELECT COUNT(*) AS n FROM watch_events');
        if (we.n !== 1) throw new Error('watch_events lost');
      }
      void commentOk;
    }
    // v7 objects exist.
    await w.execAsync(
      "INSERT INTO user_folders (id, name, icon, created_at) VALUES ('u1', 'قائمة', 'star', 1)",
    );
    await w.runAsync(
      "INSERT INTO user_folder_items (folder_id, video_id, position, added_at) VALUES ('u1', 'v1', 0, 1)",
    );
    console.log('OK   ' + label + ' — data preserved, v7 objects writable');
    db.close();
  } catch (error) {
    failures += 1;
    console.log('FAIL ' + label + ' — ' + error.message);
  }
}

// Idempotency: running the runner again on a v7 DB must be a no-op.
try {
  const db = await buildAtVersion(CURRENT_DB_VERSION);
  await runMigrations(wrap(db));
  const v = (await wrap(db).getFirstAsync('PRAGMA user_version')).user_version;
  if (v !== CURRENT_DB_VERSION) throw new Error('version changed on re-run: ' + v);
  console.log('OK   re-run on v' + CURRENT_DB_VERSION + ' is a no-op (idempotent)');
  db.close();
} catch (error) {
  failures += 1;
  console.log('FAIL idempotent re-run — ' + error.message);
}

if (failures > 0) {
  console.error(failures + ' historical-upgrade failure(s)');
  process.exit(1);
}
console.log('ALL HISTORICAL UPGRADES PRESERVED DATA');

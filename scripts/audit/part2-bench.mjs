#!/usr/bin/env node
/**
 * PART-2 audit tool (Phase 7 evidence): synthetic benchmarks at 1x / 10x /
 * 100x realistic volume for the heaviest PURE logic paths, plus EXPLAIN
 * QUERY PLAN checks for the hot SQLite reads against the real v7 schema.
 *
 * Paths benched (all pure domain modules, imported from TS source):
 *  1. planSync (domain/syncDiff) — the scan-diff planner, in BOTH shapes:
 *     steady-state (ids unchanged; relink loop skips) and worst-case mass
 *     relink (permission re-grant / restore: every id changed, every
 *     fingerprint unique) which exercises the per-asset absent-row filter.
 *  2. sortVideos + partitionAppOnly (domain/videoSort) — the folder-grid
 *     pipeline, 'name' mode (Arabic localeCompare, the expensive one).
 *  3. matchesQuery + suggestTokens (domain/search) — library search, cold
 *     cache (first keystroke normalizes everything) and warm (cached).
 *
 * Requires the resolve hook for extensionless TS imports:
 *   node --import ./scripts/audit/register-ts-resolve.mjs scripts/audit/part2-bench.mjs
 */
import { DatabaseSync } from 'node:sqlite';
import {
  MIGRATION_V1_STATEMENTS,
  MIGRATION_V2_STATEMENTS,
  MIGRATION_V3_STATEMENTS,
  MIGRATION_V4_STATEMENTS,
  MIGRATION_V5_STATEMENTS,
  MIGRATION_V6_STATEMENTS,
  MIGRATION_V7_STATEMENTS,
} from '../../src/data/migrations.ts';
import { planSync } from '../../src/domain/syncDiff.ts';
import { sortVideos, partitionAppOnly } from '../../src/domain/videoSort.ts';
import { matchesQuery, suggestTokens } from '../../src/domain/search.ts';

function ms(ns) {
  return (Number(ns) / 1e6).toFixed(1);
}
function hr() {
  return process.hrtime.bigint();
}

function makeRow(i, opts = {}) {
  return {
    id: opts.idPrefix ? `${opts.idPrefix}${i}` : `row-${i}`,
    uri: `content://media/${i}`,
    filename: opts.filename ?? `VID_${String(i).padStart(6, '0')}.mp4`,
    folder_id: 'cam',
    storage: 'gallery',
    duration_ms: 1000 + (i % 900),
    width: 1080,
    height: 1920,
    file_created_at: i,
    file_modified_at: i,
    added_to_library_at: i,
    is_missing: 0,
    is_hidden: 0,
    is_private: 0,
    watched_ms: 0,
    is_seen: 0,
    seen_at: null,
    liked: 0,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0,
    category: null,
    custom_name: null,
  };
}

function makeScan(i, opts = {}) {
  return {
    id: opts.idPrefix ? `${opts.idPrefix}${i}` : `row-${i}`,
    uri: `content://media/${i}`,
    filename: opts.filename ?? `VID_${String(i).padStart(6, '0')}.mp4`,
    folder_id: 'cam',
    duration_ms: 1000 + (i % 900),
    width: 1080,
    height: 1920,
    file_created_at: i,
    file_modified_at: i,
  };
}

console.log('== 1. planSync — steady state (ids unchanged, ~1% field updates) ==');
for (const n of [1_000, 10_000, 100_000]) {
  const rows = [];
  const collected = new Map();
  for (let i = 0; i < n; i += 1) {
    const scan = makeScan(i);
    rows.push(makeRow(i));
    collected.set(scan.id, { scan, albumId: 'cam', albumTitle: 'Camera' });
  }
  const t0 = hr();
  const plan = planSync(collected, rows);
  const t1 = hr();
  console.log(
    `  ${String(n).padStart(7)} rows -> ${ms(t1 - t0)} ms (updates ${plan.updates.length}, relinks ${plan.relinks.length})`,
  );
}

console.log('== 1b. planSync — WORST CASE mass relink (every id changed, unique fingerprints) ==');
// 100x realistic on the quadratic path is impractical to run to completion;
// the shape is measured at 1x/5x/10x and extrapolated in the report.
for (const n of [1_000, 5_000, 10_000]) {
  const rows = [];
  const collected = new Map();
  for (let i = 0; i < n; i += 1) {
    const scan = makeScan(i, { idPrefix: 'new-' });
    rows.push(makeRow(i));
    collected.set(scan.id, { scan, albumId: 'cam', albumTitle: 'Camera' });
  }
  const t0 = hr();
  const plan = planSync(collected, rows);
  const t1 = hr();
  console.log(
    `  ${String(n).padStart(7)} rows -> ${ms(t1 - t0)} ms (relinks ${plan.relinks.length})`,
  );
}

console.log('== 2. sortVideos + partitionAppOnly (folder grid, name mode) ==');
for (const n of [1_000, 10_000, 100_000]) {
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    rows.push({
      filename: `مقطع-${i}-فيديو.mp4`,
      file_created_at: (i * 2654435761) % 1_000_000, // shuffled keys
      duration_ms: i % 5000,
      custom_name: null,
      is_private: i % 10 === 0 ? 1 : 0,
    });
  }
  const t0 = hr();
  const sorted = sortVideos(rows, 'name');
  const { regular, appOnly } = partitionAppOnly(sorted);
  const t1 = hr();
  console.log(
    `  ${String(n).padStart(7)} rows -> ${ms(t1 - t0)} ms (regular ${regular.length} / appOnly ${appOnly.length})`,
  );
}

console.log('== 3. matchesQuery — whole library per keystroke (ar query) ==');
for (const n of [2_000, 20_000, 200_000]) {
  const names = [];
  for (let i = 0; i < n; i += 1) {
    names.push(`VID_${i} مباراة الأهلي ${i % 97}.mp4`);
  }
  const t0 = hr();
  let hits = 0;
  for (const name of names) {
    if (matchesQuery(name, 'مباراه الاهلي')) hits += 1; // typo'd (ة→ه) + folded
  }
  const t1 = hr();
  console.log(`  cold ${String(n).padStart(7)} files -> ${ms(t1 - t0)} ms (${hits} hits)`);
  const t2 = hr();
  for (const name of names) {
    if (matchesQuery(name, 'مباراه الاهلي')) hits += 1;
  }
  const t3 = hr();
  console.log(`  warm ${String(n).padStart(7)} files -> ${ms(t3 - t2)} ms (cache hit path)`);
}

console.log('== 3b. suggestTokens (idle hashtag row over the whole library) ==');
for (const n of [2_000, 20_000, 200_000]) {
  const names = [];
  for (let i = 0; i < n; i += 1) {
    names.push(`VID_${i} مباراة الأهلي ${i % 97}.mp4`);
  }
  const t0 = hr();
  const out = suggestTokens('مبارا', names, 8);
  const t1 = hr();
  console.log(`  ${String(n).padStart(7)} files -> ${ms(t1 - t0)} ms (${out.length} suggestions)`);
}

console.log('== 4. EXPLAIN QUERY PLAN — hot reads against the real v7 schema ==');
{
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const ALL = [
    MIGRATION_V1_STATEMENTS, MIGRATION_V2_STATEMENTS, MIGRATION_V3_STATEMENTS,
    MIGRATION_V4_STATEMENTS, MIGRATION_V5_STATEMENTS, MIGRATION_V6_STATEMENTS,
    MIGRATION_V7_STATEMENTS,
  ];
  for (const statements of ALL) {
    for (const st of statements) db.exec(st);
  }
  db.exec('PRAGMA user_version = 7');
  // Seed enough rows for the planner to prefer indexes when they exist.
  db.prepare(
    "INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('cam', 'Camera', 'الكاميرا', 1)",
  ).run();
  const ins = db.prepare(
    "INSERT INTO videos (id, uri, filename, folder_id, duration_ms, width, height, file_created_at, file_modified_at, added_to_library_at, playback_rate_custom, is_hidden, storage, is_private, custom_name) VALUES (?, 'content://x', ?, 'cam', 1, 1, 1, 1, 1, 1, 0, 0, 'gallery', 0, NULL)",
  );
  for (let i = 0; i < 5_000; i += 1) {
    ins.run(`row-${i}`, `v${i}.mp4`);
  }
  db.prepare(
    'INSERT INTO watch_events (video_id, watched_ms, occurred_at) VALUES (?, ?, ?)',
  ).run('row-1', 500, 1);

  const plans = [
    ['loadAll', 'SELECT * FROM videos'],
    ['byId', 'SELECT * FROM videos WHERE id = ?'],
    ['commentsForVideo', 'SELECT * FROM comments WHERE video_id = ? ORDER BY created_at ASC, id ASC'],
    ['folderItems', 'SELECT video_id FROM user_folder_items WHERE folder_id = ? ORDER BY position ASC, added_at ASC'],
    ['watchAggSince', 'SELECT we.video_id, v.folder_id, COALESCE(v.custom_name, v.filename) AS display, SUM(we.watched_ms) AS total_ms, COUNT(we.id) AS plays FROM watch_events we JOIN videos v ON v.id = we.video_id WHERE we.occurred_at >= ? GROUP BY we.video_id ORDER BY total_ms DESC'],
  ];
  for (const [label, sql] of plans) {
    const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(
      ...(/\?/.test(sql) ? ['row-1'] : []),
    );
    const detail = rows.map((r) => r.detail).join(' | ');
    console.log(`  ${label}: ${detail}`);
  }
}

console.log('\nGrowth shape: compare each 10x step — linear logic multiplies by ~10x.');

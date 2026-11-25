import { formatNoteTime, notePositionFromSeconds } from '../domain/timedNotes';
import { setPendingSeek, takePendingSeek } from '../services/seekBridge';
import { runMigrations, MIGRATION_V1_STATEMENTS, MIGRATION_V2_STATEMENTS, MIGRATION_V3_STATEMENTS, MIGRATION_V4_STATEMENTS, MIGRATION_V5_STATEMENTS, MIGRATION_V6_STATEMENTS, MIGRATION_V7_STATEMENTS } from '../data/migrations';
import * as commentsRepo from '../data/commentsRepo';
import { openTestDb } from './helpers/sqliteDriver';

describe('timed notes', () => {
  it('formats times', () => {
    expect(formatNoteTime(0)).toBe('0:00');
    expect(formatNoteTime(14_000)).toBe('0:14');
    expect(formatNoteTime(75_900)).toBe('1:15');
    expect(formatNoteTime(3_725_000)).toBe('1:02:05');
    expect(formatNoteTime(-5)).toBe('0:00');
  });
  it('position from seconds', () => {
    expect(notePositionFromSeconds(14.2)).toBe(14200);
    expect(notePositionFromSeconds(NaN)).toBeNull();
    expect(notePositionFromSeconds(-1)).toBeNull();
    expect(notePositionFromSeconds(null)).toBeNull();
  });
  it('the pending seek is consumed once and only by its video', () => {
    setPendingSeek('a', 5000);
    expect(takePendingSeek('b')).toBeNull();
    expect(takePendingSeek('a')).toBe(5000);
    expect(takePendingSeek('a')).toBeNull();
  });
});

describe('v10 migration keeps old comments as general notes (real SQLite)', () => {
  it('old rows survive with position_ms NULL; new timed notes sort first by time', async () => {
    const db = await openTestDb();
    const versions = [MIGRATION_V1_STATEMENTS, MIGRATION_V2_STATEMENTS, MIGRATION_V3_STATEMENTS, MIGRATION_V4_STATEMENTS, MIGRATION_V5_STATEMENTS, MIGRATION_V6_STATEMENTS, MIGRATION_V7_STATEMENTS];
    for (let v = 1; v <= versions.length; v += 1) {
      for (const st of versions[v - 1]) {
        await db.execAsync(st);
      }
      await db.execAsync(`PRAGMA user_version = ${v}`);
    }
    await db.runAsync(`INSERT OR IGNORE INTO folders (id, album_title, display_name, created_at) VALUES ('f','F','F',1)`);
    await db.runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at) VALUES ('v1','u','v1.mp4','f',1000,1,1)`,
    );
    await db.runAsync(`INSERT INTO comments (video_id, body, created_at, updated_at) VALUES ('v1','old one',10,10)`);
    await db.runAsync(`INSERT INTO comments (video_id, body, created_at, updated_at) VALUES ('v1','old two',20,20)`);

    await runMigrations(db);

    const old = await commentsRepo.listForVideo(db as never, 'v1');
    expect(old.map((c) => [c.body, c.position_ms])).toEqual([
      ['old one', null],
      ['old two', null],
    ]);
    await commentsRepo.addComment(db as never, 'v1', 'late', 30_000);
    await commentsRepo.addComment(db as never, 'v1', 'early', 14_000);
    const all = await commentsRepo.listForVideo(db as never, 'v1');
    expect(all.map((c) => c.body)).toEqual(['early', 'late', 'old one', 'old two']);
    db.close();
  });
});

import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations, CURRENT_DB_VERSION } from '../data/migrations';
import { markEncrypted, markDecrypted, getVideoById } from '../data/videosRepo';

describe('v11 is_encrypted', () => {
  it('migrates old rows as plain and guards the flag by old uri', async () => {
    const db = await openTestDb();
    await runMigrations(db);
    expect(CURRENT_DB_VERSION).toBe(11);
    await db.runAsync(
      `INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('f','a','a',1)`,
    );
    await db.runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private)
       VALUES ('v','file:///a.mp4','a.mp4','f',1000,1,1,'private',1)`,
    );
    expect((await getVideoById(db, 'v'))?.is_encrypted).toBe(0);
    expect(
      await markEncrypted(db, 'v', { oldUri: 'file:///wrong', newUri: 'file:///a.mrlv' }),
    ).toBe(false);
    expect(
      await markEncrypted(db, 'v', { oldUri: 'file:///a.mp4', newUri: 'file:///a.mrlv' }),
    ).toBe(true);
    const r = await getVideoById(db, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([1, 'file:///a.mrlv']);
    expect(await markEncrypted(db, 'v', { oldUri: 'file:///a.mp4', newUri: 'x' })).toBe(false);
    expect(
      await markDecrypted(db, 'v', { oldUri: 'file:///a.mrlv', newUri: 'file:///a.mp4' }),
    ).toBe(true);
    expect((await getVideoById(db, 'v'))?.is_encrypted).toBe(0);
  });
});

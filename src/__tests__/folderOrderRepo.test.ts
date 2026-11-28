import { runMigrations } from '../data/migrations';
import * as userFoldersRepo from '../data/userFoldersRepo';
import {
  USER_FOLDER_ORDER_DECOY_KEY,
  USER_FOLDER_ORDER_KEY,
  loadUserFolderOrders,
  saveUserFolderOrder,
} from '../data/userFolderOrderRepo';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';

/** 8.0.4: the order lives in the settings table; user_folders is never touched (real SQLite). */
let mockDb: RealSqliteDb;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

describe('user folder order repo over real SQLite', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb as never);
    await userFoldersRepo.createUserFolder(
      mockDb as never,
      { id: 'uf_a', name: 'A', icon: 'folder', created_at: 1 },
      [],
    );
  });

  afterEach(() => {
    mockDb.close();
  });

  it('round-trips both scopes without mixing them', async () => {
    await saveUserFolderOrder(false, ['uf_b', 'uf_a']);
    await saveUserFolderOrder(true, ['ufd_x']);
    expect(await loadUserFolderOrders()).toEqual({ real: ['uf_b', 'uf_a'], decoy: ['ufd_x'] });
    const rows = await mockDb.getAllAsync<{ key: string }>('SELECT key FROM settings WHERE key LIKE ?', ['user_folder_order%']);
    expect(rows.map((r) => r.key).sort()).toEqual([USER_FOLDER_ORDER_KEY, USER_FOLDER_ORDER_DECOY_KEY].sort());
  });

  it('nothing saved or corrupt: empty lists', async () => {
    expect(await loadUserFolderOrders()).toEqual({ real: [], decoy: [] });
    await mockDb.runAsync("INSERT INTO settings (key, value) VALUES ('user_folder_order', 'oops{')");
    expect(await loadUserFolderOrders()).toEqual({ real: [], decoy: [] });
  });

  it('saving the order never changes user_folders or user_folder_items', async () => {
    const before = await mockDb.getAllAsync('SELECT * FROM user_folders');
    await saveUserFolderOrder(false, ['uf_a']);
    expect(await mockDb.getAllAsync('SELECT * FROM user_folders')).toEqual(before);
    expect(await mockDb.getAllAsync('SELECT * FROM user_folder_items')).toEqual([]);
  });
});

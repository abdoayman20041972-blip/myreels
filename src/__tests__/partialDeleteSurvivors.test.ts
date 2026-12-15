/**
 * v5.7 regressions — the partial-delete survivor fix.
 *
 * The native `deleteAssets` walks the batch id-by-id and throws on the FIRST
 * failure, so "3 of 20 deleted, then error" is a real device shape. The old
 * all-or-nothing rollback deleted the private copies of already-deleted
 * originals — destroying the user's ONLY remaining copy of those files.
 * These tests pin the new contract: copies whose original is CONFIRMED gone
 * keep their private state; only the SURVIVORS roll back.
 */

import type { VideoRow } from '../data/types';
import { useLibraryStore } from '../state/libraryStore';
import * as videosRepo from '../data/videosRepo';

const mockFakeDb = { withTransactionAsync: jest.fn(async (fn: () => Promise<void>) => fn()) };

function makeVideo(overrides: Partial<VideoRow> = {}): VideoRow {
  return {
    id: 'v1',
    uri: 'file://v1.mp4',
    filename: 'v1.mp4',
    folder_id: 'f1',
    storage: 'gallery' as const,
    duration_ms: 20000,
    width: 1080,
    height: 1920,
    file_created_at: 100,
    file_modified_at: 100,
    added_to_library_at: 100,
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
    ...overrides,
  };
}

function seedStore(videos: VideoRow[]): void {
  useLibraryStore.setState({
    hydrated: true,
    videos: new Map(videos.map((v) => [v.id, v])),
    folders: new Map(),
    commentCounts: {},
    lastSyncAt: null,
    syncing: false,
  });
}

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockFakeDb),
}));
jest.mock('../data/videosRepo', () => ({
  convertToPrivate: jest.fn(),
  revertToGallery: jest.fn(),
}));
jest.mock('../data/foldersRepo', () => ({ upsertFolders: jest.fn() }));
jest.mock('../data/settingsRepo', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(),
  SETTINGS_KEYS: { lastSyncAt: 'lastSyncAt' },
}));
jest.mock('../data/commentsRepo', () => ({ countsByVideo: jest.fn(async () => ({})) }));
jest.mock('../services/privateStore', () => ({
  copyGalleryFileToPrivate: jest.fn(async (_id: string, filename: string, area: string) => ({
    uri: `file://${area}/${filename}`,
    filename,
  })),
  moveWithinPrivate: jest.fn(async (_uri: string, filename: string, area: string) => ({
    uri: `file://${area}/${filename}`,
    filename,
  })),
  deletePrivateFile: jest.fn(),
  deleteFromGallery: jest.fn(),
  deleteFromGalleryWithSurvivors: jest.fn(
    async (ids: string[]) => ({ deleted: ids, survivors: [] as string[] }),
  ),
  exportPrivateToGallery: jest.fn(),
}));
jest.mock('../services/deleteRecovery', () => ({
  journalPendingDeletes: jest.fn(async () => []),
  removePendingDeletes: jest.fn(async () => []),
}));
jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
  readVideoPermission: jest.fn(async () => null),
  requestVideoPermission: jest.fn(async () => null),
  openSystemSettings: jest.fn(),
}));
jest.mock('../state/leakStore', () => {
  const addLeaks = jest.fn(async () => {});
  return { useLeakStore: { getState: () => ({ addLeaks }) }, __addLeaks: addLeaks };
});
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
  errorLogEntries: jest.fn(() => []),
  shareErrorLogText: jest.fn(() => ''),
  clearErrorLog: jest.fn(),
}));


describe('v5.7 — partial gallery delete keeps confirmed-deleted copies (bulk app-only)', () => {
  const priv = jest.requireMock('../services/privateStore');
  const leak = jest.requireMock('../state/leakStore');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // 8.2.0 — THE SURVIVOR BRANCH SERVES BOTH DESTINATIONS, and they differ:
  // app-only keeps the row + copy and registers a leak; the vault still rolls
  // back (a hidden video whose original survived must not stay hidden).

  it('app-only: keeps EVERY copy, leaves both rows app-only and registers the survivor', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4', folder_id: 'cam' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4', folder_id: 'cam' }),
    ]);
    // The native delete died midway: g1's original is GONE, g2's survived.
    (priv.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: ['g1'],
      survivors: ['g2'],
    });

    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['g1', 'g2']);

    // Both rows are app-only now: nothing rolled back, nothing failed.
    expect(outcome).toEqual({
      moved: 2,
      denied: false,
      failed: 0,
      noOp: 0,
      noPermission: false,
      // 8.2.2 — the surviving original is counted and reported, not just
      // registered as a leak the user has to notice.
      survivors: 1,
    });
    expect(videosRepo.revertToGallery).not.toHaveBeenCalled();
    // The copies stay: g2's sandbox copy may be his only copy.
    expect(priv.deletePrivateFile).not.toHaveBeenCalled();
    // Only the survivor is registered — g1's original is really gone.
    expect(leak.__addLeaks).toHaveBeenCalledTimes(1);
    expect(leak.__addLeaks).toHaveBeenCalledWith([{ videoId: 'g2', assetId: 'g2', by: 'id' }]);
    const state = useLibraryStore.getState();
    expect(state.videos.get('g1')).toMatchObject({ storage: 'private', is_private: 1 });
    expect(state.videos.get('g2')).toMatchObject({
      storage: 'private',
      is_private: 1,
      folder_id: 'cam',
      uri: 'file://private/g2.mp4',
    });
  });

  it('app-only: a full denial is not a denial — every row stays app-only with its original registered', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4' }),
    ]);
    (priv.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['g1', 'g2'],
    });

    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['g1', 'g2']);

    expect(outcome).toMatchObject({ moved: 2, failed: 0, denied: false });
    expect(priv.deletePrivateFile).not.toHaveBeenCalled();
    expect(leak.__addLeaks).toHaveBeenCalledWith([
      { videoId: 'g1', assetId: 'g1', by: 'id' },
      { videoId: 'g2', assetId: 'g2', by: 'id' },
    ]);
    const state = useLibraryStore.getState();
    expect(state.videos.get('g1')?.is_private).toBe(1);
    expect(state.videos.get('g2')?.is_private).toBe(1);
  });

  it('vault: a rollback transaction that dies does not reject the bulk move (M7)', async () => {
    seedStore([makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' })]);
    (priv.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['g1'],
    });
    // The DB dies exactly when the rollback runs.
    mockFakeDb.withTransactionAsync.mockRejectedValueOnce(new Error('db closed'));

    // 8.2.0 — PORTED to the VAULT path: an app-only survivor no longer rolls
    // back, so the vault is the path that still has a rollback to die in.
    // Before M7 this rejected out of the store: the screen's busy bar (cleared
    // only in .then) stayed up and the caller got no outcome at all.
    const outcome = await useLibraryStore.getState().hideVideosBulk(['g1']);

    expect(outcome).toMatchObject({ moved: 0, failed: 1, denied: true });
    // Nothing was published as hidden: the DB row is still a gallery row.
    expect(useLibraryStore.getState().videos.get('g1')).toMatchObject({ storage: 'gallery' });
  });

  it('vault: the same survivors still roll back — a hidden row is never left hidden-but-visible', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4' }),
    ]);
    (priv.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: ['g1'],
      survivors: ['g2'],
    });

    const outcome = await useLibraryStore.getState().hideVideosBulk(['g1', 'g2']);

    expect(outcome).toMatchObject({ moved: 1, failed: 1, denied: false });
    expect(videosRepo.revertToGallery).toHaveBeenCalledTimes(1);
    expect(videosRepo.revertToGallery).toHaveBeenCalledWith(mockFakeDb, 'g2', {
      uri: 'file://g2.mp4',
      filename: 'g2.mp4',
      isHidden: false,
      folderId: 'f1',
    });
    expect(priv.deletePrivateFile).toHaveBeenCalledTimes(1);
    expect(priv.deletePrivateFile).toHaveBeenCalledWith('file://vault/g2.mp4');
    // The vault never registers a leak here: it rolled the row back instead.
    expect(leak.__addLeaks).not.toHaveBeenCalled();
    expect(useLibraryStore.getState().videos.get('g2')).toMatchObject({ storage: 'gallery' });
  });
});

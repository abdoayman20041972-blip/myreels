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
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
  errorLogEntries: jest.fn(() => []),
  shareErrorLogText: jest.fn(() => ''),
  clearErrorLog: jest.fn(),
}));


describe('v5.7 — partial gallery delete keeps confirmed-deleted copies (bulk app-only)', () => {
  const priv = jest.requireMock('../services/privateStore');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps the copies of deleted originals and rolls back ONLY the survivors', async () => {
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

    // g1 moved for real; g2 failed per-file; NOT a denial (something moved).
    expect(outcome.moved).toBe(1);
    expect(outcome.failed).toBe(1);
    expect(outcome.denied).toBe(false);
    // The survivor rolled back to its gallery row…
    expect(videosRepo.revertToGallery).toHaveBeenCalledTimes(1);
    expect(videosRepo.revertToGallery).toHaveBeenCalledWith(mockFakeDb, 'g2', {
      uri: 'file://g2.mp4',
      filename: 'g2.mp4',
      isHidden: false,
      folderId: 'cam',
    });
    // …and ONLY the survivor's copy was deleted. Deleting g1's copy too is
    // the data-loss bug this pins.
    expect(priv.deletePrivateFile).toHaveBeenCalledTimes(1);
    expect(priv.deletePrivateFile).toHaveBeenCalledWith('file://private/g2.mp4');
    // In memory: g1 private, g2 gallery.
    const state = useLibraryStore.getState();
    expect(state.videos.get('g1')).toMatchObject({ storage: 'private', is_private: 1 });
    expect(state.videos.get('g2')).toMatchObject({ storage: 'gallery' });
  });

  it('a rollback transaction that dies does not reject the bulk move (M7)', async () => {
    seedStore([makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' })]);
    (priv.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['g1'],
    });
    // The DB dies exactly when the rollback runs.
    mockFakeDb.withTransactionAsync.mockRejectedValueOnce(new Error('db closed'));

    // Before M7 this rejected out of the store: the screen's busy bar (cleared
    // only in .then) stayed up and the caller got no outcome at all.
    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['g1']);

    expect(outcome).toMatchObject({ moved: 0, failed: 1, denied: true });
    // Nothing was published as private: the DB row is still a gallery row.
    expect(useLibraryStore.getState().videos.get('g1')).toMatchObject({ storage: 'gallery' });
  });

  it('full denial keeps the old signal (nothing moved, everything rolls back)', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4' }),
    ]);
    (priv.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['g1', 'g2'],
    });

    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['g1', 'g2']);

    expect(outcome).toMatchObject({ moved: 0, failed: 2, denied: true });
    expect(priv.deletePrivateFile).toHaveBeenCalledTimes(2);
  });
});

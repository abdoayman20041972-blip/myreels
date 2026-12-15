/**
 * v2.6 — per-video «خاص بالتطبيق» (app-only) + bulk multi-select marks.
 *
 * Covers the shared bulk engine (moveVideosToArea) through its public store
 * actions: the one-dialog-for-the-batch gallery deletion, the keep-folder_id
 * invariant, the hide/unhide round-trip that preserves the mark,
 * restore-to-library and the feed visibility of app-only rows (they stay in
 * their folder).
 *
 * 8.2.0 — a denied/surviving gallery delete no longer rolls an app-only row
 * back (the VAULT still does; stores.test.ts pins that): the row keeps the
 * mark and its sandbox copy, and the exposed original is registered in the
 * leak registry for him to delete himself.
 */

import * as videosRepo from '../data/videosRepo';
import { useLibraryStore, computeFolderCounts } from '../state/libraryStore';
import { createFeedStore } from '../state/feedStore';
import { isLibraryVisible } from '../domain/visibility';
import {
  MIGRATION_V5_STATEMENTS,
  CURRENT_DB_VERSION,
} from '../data/migrations';
import type { VideoRow } from '../data/types';

// Shared fake db object: assertions compare it by deep equality, and since
// v3.0 it carries a withTransactionAsync FUNCTION (bulk batches wrap their
// writes in one tx) the factory and the assertions must reference the SAME
// object — Jest compares functions by reference.
const mockFakeDb = {
  __fake: true,
  withTransactionAsync: async (fn: () => Promise<void>) => fn(),
};

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockFakeDb),
}));

jest.mock('../data/videosRepo', () => ({
  setWatchProgress: jest.fn(async () => {}),
  markUnseen: jest.fn(async () => {}),
  setLiked: jest.fn(async () => {}),
  setPlaybackRate: jest.fn(async () => {}),
  setHidden: jest.fn(async () => {}),
  resetWatchHistory: jest.fn(async () => {}),
  getAllVideos: jest.fn(async () => []),
  convertToPrivate: jest.fn(async () => {}),
  revertToGallery: jest.fn(async () => {}),
  relinkToGallery: jest.fn(async () => {}),
  setMissingState: jest.fn(async () => {}),
  backfillDuration: jest.fn(async () => {}),
}));

jest.mock('../data/foldersRepo', () => ({
  upsertFolders: jest.fn(async () => {}),
  getAllFolders: jest.fn(async () => []),
}));

jest.mock('expo-media-library/legacy', () => ({
  getAlbumsAsync: jest.fn(async () => [{ id: 'album-9', title: 'Download' }]),
}));

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
}));

// 8.2.0 — an app-only move whose gallery delete left survivors now registers
// the surviving original in the leak registry instead of rolling the row
// back. Mocked (not the real store) so the suite never opens a database.
jest.mock('../state/leakStore', () => {
  const addLeaks = jest.fn(async () => {});
  return { useLeakStore: { getState: () => ({ addLeaks }) }, __addLeaks: addLeaks };
});

jest.mock('../services/privateStore', () => {
  let assetCounter = 0;
  return {
    copyGalleryFileToPrivate: jest.fn(async (_id: string, filename: string, area: string) => ({
      uri: `file://${area}/${filename}`,
      filename,
    })),
    moveWithinPrivate: jest.fn(async (_uri: string, filename: string, area: string) => ({
      uri: `file://${area}/${filename}`,
      filename,
    })),
    deleteFromGallery: jest.fn(async () => {}),
    deleteFromGalleryWithSurvivors: jest.fn(async (ids: string[]) => ({
      deleted: ids,
      survivors: [] as string[],
    })),
    deletePrivateFile: jest.fn(),
    exportPrivateToGallery: jest.fn(async () => {
      assetCounter += 1;
      return {
        id: `new-asset-${assetCounter}`,
        uri: `content://media/new-asset-${assetCounter}`,
        filename: 'v1.mp4',
        duration: 30,
        width: 1080,
        height: 1920,
        creationTime: 111,
        modificationTime: 222,
        albumId: 'album-9',
      };
    }),
    privateFileExists: jest.fn(() => true),
  };
});

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    muted: 'muted',
    lastSyncAt: 'last_sync_at',
    hapticsEnabled: 'haptics_enabled',
    defaultSpeed: 'default_speed',
    hideWatched: 'hide_watched',
    muteOnLaunch: 'mute_on_launch',
    appLockEnabled: 'app_lock_enabled',
    lockTimeoutSec: 'lock_timeout_sec',
    hiddenFolderVisible: 'hidden_folder_visible',
    hiddenPwSalt: 'hidden_pw_salt',
    hiddenPwHash: 'hidden_pw_hash',
    accentColor: 'accent_color',
    showActionLabels: 'show_action_labels',
    showFolderChip: 'show_folder_chip',
    showFilename: 'show_filename',
    progressThickness: 'progress_thickness',
  },
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));

const fakeDb = mockFakeDb as unknown as never;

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
  jest.clearAllMocks();
}

describe('DB v5 migration (legacy v2.5 private-folder rows)', () => {
  it('v5 seeds unsorted FIRST, adds the is_private column and turns old private-folder rows app-only', () => {
    // v6.5 — DB v7 adds the user-folder tables.
    expect(CURRENT_DB_VERSION).toBe(11);
    // Membership asserts (audit F-03 added a leading seed — positions no
    // longer pin the meaning). Legacy rows: folder 'private' -> is_private=1
    // + back to a real folder id.
    expect(MIGRATION_V5_STATEMENTS).toContain(
      `ALTER TABLE videos ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0`,
    );
    expect(MIGRATION_V5_STATEMENTS).toContain(
      `UPDATE videos SET is_private = 1, folder_id = 'unsorted' WHERE storage = 'private' AND is_hidden = 0 AND folder_id = 'private'`,
    );
    // THE F-03 landmine: the UPDATE moves rows INTO 'unsorted', which only
    // a gallery sync ever created — the seed must exist AND run before it.
    const seedIndex = MIGRATION_V5_STATEMENTS.findIndex((s) =>
      /^INSERT OR IGNORE INTO folders/.test(s),
    );
    const updateIndex = MIGRATION_V5_STATEMENTS.findIndex((s) => /^UPDATE videos/.test(s));
    expect(seedIndex).toBeGreaterThanOrEqual(0);
    expect(updateIndex).toBeGreaterThan(seedIndex);
  });
});

describe('markVideosAppOnlyBulk (gallery rows -> app-only)', () => {
  const privateStore = jest.requireMock('../services/privateStore');

  it('copies each file, marks each row and deletes the originals with ONE call — folder_id NEVER changes', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4', folder_id: 'cam' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4', folder_id: 'cam' }),
    ]);

    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['g1', 'g2']);

    expect(outcome).toEqual({
      moved: 2,
      denied: false,
      failed: 0,
      noOp: 0,
      noPermission: false,
      survivors: 0,
    });
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledTimes(2);
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledWith('g1', 'g1.mp4', 'private', 'file://g1.mp4');
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledWith('g2', 'g2.mp4', 'private', 'file://g2.mp4');
    // THE core bulk promise: exactly ONE system dialog for the whole batch.
    expect(privateStore.deleteFromGalleryWithSurvivors).toHaveBeenCalledTimes(1);
    expect(privateStore.deleteFromGalleryWithSurvivors).toHaveBeenCalledWith(['g1', 'g2']);
    // THE v2.6 promise: the rows stay in their folder, marked app-only.
    const state = useLibraryStore.getState();
    expect(state.videos.get('g1')).toMatchObject({
      storage: 'private',
      is_hidden: 0,
      is_private: 1,
      folder_id: 'cam',
      uri: 'file://private/g1.mp4',
    });
    expect(state.videos.get('g2')).toMatchObject({
      storage: 'private',
      is_private: 1,
      folder_id: 'cam',
    });
    // The repo call carries the mark (and never a folder change).
    expect(videosRepo.convertToPrivate).toHaveBeenCalledWith(fakeDb, 'g1', {
      uri: 'file://private/g1.mp4',
      filename: 'g1.mp4',
      hidden: false,
      appOnly: true,
    });
  });

  it('a denied system dialog keeps the videos app-only and registers the exposed originals', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4', folder_id: 'cam' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4', folder_id: 'cam' }),
    ]);
    (privateStore.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['g1', 'g2'],
    });

    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['g1', 'g2']);

    // 8.2.0 — app-only is the OPPOSITE of the vault on survivors: the row
    // stays app-only, the sandbox copy stays (it may be the only copy), and
    // the surviving gallery original is what he deletes himself.
    expect(outcome).toEqual({
      moved: 2,
      denied: false,
      failed: 0,
      noOp: 0,
      noPermission: false,
      // 8.2.2 — both originals survived, and the outcome now SAYS so (the
      // screen's toast used to celebrate a move whose delete had failed).
      survivors: 2,
    });
    expect(videosRepo.revertToGallery).not.toHaveBeenCalled();
    expect(privateStore.deletePrivateFile).not.toHaveBeenCalled();
    // The originals are registered by id: a private row keeps its own
    // MediaStore asset id, so the row's id IS the surviving original.
    const leakStore = jest.requireMock('../state/leakStore');
    expect(leakStore.__addLeaks).toHaveBeenCalledTimes(1);
    expect(leakStore.__addLeaks).toHaveBeenCalledWith([
      { videoId: 'g1', assetId: 'g1', by: 'id' },
      { videoId: 'g2', assetId: 'g2', by: 'id' },
    ]);
    // Both rows stay app-only in their own folder.
    const state = useLibraryStore.getState();
    expect(state.videos.get('g1')).toMatchObject({
      storage: 'private',
      is_private: 1,
      folder_id: 'cam',
      uri: 'file://private/g1.mp4',
    });
    expect(state.videos.get('g2')).toMatchObject({
      storage: 'private',
      is_private: 1,
      folder_id: 'cam',
      uri: 'file://private/g2.mp4',
    });
  });

  it('no leak is registered when every original really was deleted', async () => {
    seedStore([makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' })]);
    await useLibraryStore.getState().markVideosAppOnlyBulk(['g1']);
    const leakStore = jest.requireMock('../state/leakStore');
    expect(leakStore.__addLeaks).not.toHaveBeenCalled();
  });

  it('a mixed batch: the sandbox move commits and the gallery row stays app-only on a denial', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4', folder_id: 'cam' }),
      makeVideo({
        id: 'd1',
        filename: 'd1.mp4',
        uri: 'file://downloads/d1.mp4',
        storage: 'private',
        folder_id: 'downloads',
      }),
    ]);
    (privateStore.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['g1'],
    });

    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['d1', 'g1']);

    // The download moved (rename, no dialog); the gallery row keeps the mark
    // and its copy, and its exposed original is registered (8.2.0).
    expect(outcome).toEqual({
      moved: 2,
      denied: false,
      failed: 0,
      noOp: 0,
      noPermission: false,
      survivors: 1,
    });
    expect(privateStore.moveWithinPrivate).toHaveBeenCalledWith(
      'file://downloads/d1.mp4',
      'd1.mp4',
      'private',
    );
    const leakStore = jest.requireMock('../state/leakStore');
    expect(leakStore.__addLeaks).toHaveBeenCalledWith([{ videoId: 'g1', assetId: 'g1', by: 'id' }]);
    const state = useLibraryStore.getState();
    expect(state.videos.get('d1')).toMatchObject({
      storage: 'private',
      is_private: 1,
      // Even a marked download keeps its التنزيلات folder.
      folder_id: 'downloads',
      uri: 'file://private/d1.mp4',
    });
    expect(state.videos.get('g1')).toMatchObject({
      storage: 'private',
      is_private: 1,
      uri: 'file://private/g1.mp4',
    });
  });

  it('rows already marked app-only are no-ops', async () => {
    seedStore([
      makeVideo({
        id: 'p1',
        uri: 'file://private/p1.mp4',
        storage: 'private',
        is_private: 1,
        folder_id: 'cam',
      }),
    ]);
    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['p1']);
    expect(outcome).toEqual({
      moved: 0,
      denied: false,
      failed: 0,
      noOp: 1,
      noPermission: false,
      survivors: 0,
    });
    expect(privateStore.moveWithinPrivate).not.toHaveBeenCalled();
    expect(privateStore.deleteFromGalleryWithSurvivors).not.toHaveBeenCalled();
  });

  it('a failed copy skips its row without losing anything', async () => {
    seedStore([
      makeVideo({ id: 'bad', filename: 'bad.mp4', uri: 'file://bad.mp4' }),
      makeVideo({ id: 'good', filename: 'good.mp4', uri: 'file://good.mp4' }),
    ]);
    (privateStore.copyGalleryFileToPrivate as jest.Mock).mockImplementation(
      async (id: string, filename: string) => {
        if (id === 'bad') {
          throw new Error('copy failed');
        }
        return { uri: `file://private/${filename}`, filename };
      },
    );

    const outcome = await useLibraryStore.getState().markVideosAppOnlyBulk(['bad', 'good']);

    expect(outcome.moved).toBe(1);
    expect(outcome.failed).toBe(1);
    // Only the successful copy's original is deleted.
    expect(privateStore.deleteFromGalleryWithSurvivors).toHaveBeenCalledWith(['good']);
    expect(useLibraryStore.getState().videos.get('bad')?.storage).toBe('gallery');
  });
});

describe('setVideoAppOnly (single video from the reels More sheet)', () => {
  const privateStore = jest.requireMock('../services/privateStore');

  it('marks one gallery video and reports ok — same folder, new uri', async () => {
    seedStore([makeVideo({ folder_id: 'cam' })]);
    const outcome = await useLibraryStore.getState().setVideoAppOnly('v1');
    expect(outcome).toBe('ok');
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledWith('v1', 'v1.mp4', 'private', 'file://v1.mp4');
    expect(useLibraryStore.getState().videos.get('v1')).toMatchObject({
      folder_id: 'cam',
      is_private: 1,
      storage: 'private',
    });
  });

  it('is a no-op for an already-marked video', async () => {
    seedStore([
      makeVideo({ storage: 'private', is_private: 1, uri: 'file://private/v1.mp4' }),
    ]);
    expect(await useLibraryStore.getState().setVideoAppOnly('v1')).toBe('no-op');
  });

  it('a surviving original still reports ok — the video is app-only with a leak', async () => {
    seedStore([makeVideo()]);
    (privateStore.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['v1'],
    });
    expect(await useLibraryStore.getState().setVideoAppOnly('v1')).toBe('ok');
    expect(videosRepo.revertToGallery).not.toHaveBeenCalled();
    const leakStore = jest.requireMock('../state/leakStore');
    expect(leakStore.__addLeaks).toHaveBeenCalledWith([{ videoId: 'v1', assetId: 'v1', by: 'id' }]);
  });
});

describe('hide/unhide keeps the app-only mark (vault round-trip)', () => {
  const privateStore = jest.requireMock('../services/privateStore');

  it('hiding a marked video moves it to the vault WITHOUT losing the mark or folder', async () => {
    seedStore([
      makeVideo({
        storage: 'private',
        is_private: 1,
        folder_id: 'cam',
        uri: 'file://private/v1.mp4',
      }),
    ]);
    const outcome = await useLibraryStore.getState().setVideoHidden('v1', true);
    expect(outcome).toBe('ok');
    expect(privateStore.moveWithinPrivate).toHaveBeenCalledWith(
      'file://private/v1.mp4',
      'v1.mp4',
      'vault',
    );
    expect(useLibraryStore.getState().videos.get('v1')).toMatchObject({
      storage: 'private',
      is_hidden: 1,
      is_private: 1,
      folder_id: 'cam',
      uri: 'file://vault/v1.mp4',
    });
  });

  it('un-hiding a marked video returns it APP-ONLY (no gallery export, no dialog)', async () => {
    seedStore([
      makeVideo({
        storage: 'private',
        is_hidden: 1,
        is_private: 1,
        folder_id: 'cam',
        uri: 'file://vault/v1.mp4',
      }),
    ]);
    const outcome = await useLibraryStore.getState().setVideoHidden('v1', false);
    expect(outcome).toBe('ok');
    expect(privateStore.moveWithinPrivate).toHaveBeenCalledWith(
      'file://vault/v1.mp4',
      'v1.mp4',
      'private',
    );
    expect(privateStore.exportPrivateToGallery).not.toHaveBeenCalled();
    expect(useLibraryStore.getState().videos.get('v1')).toMatchObject({
      storage: 'private',
      is_hidden: 0,
      is_private: 1,
      folder_id: 'cam',
      uri: 'file://private/v1.mp4',
    });
  });

  it('bulk restore (hidden screen) also keeps a marked video app-only', async () => {
    seedStore([
      makeVideo({
        storage: 'private',
        is_hidden: 1,
        is_private: 1,
        folder_id: 'cam',
        uri: 'file://vault/v1.mp4',
      }),
    ]);
    const outcome = await useLibraryStore.getState().restoreToLibraryBulk(['v1']);
    expect(outcome.ok).toBe(1);
    expect(privateStore.exportPrivateToGallery).not.toHaveBeenCalled();
    expect(useLibraryStore.getState().videos.get('v1')).toMatchObject({
      is_hidden: 0,
      is_private: 1,
      folder_id: 'cam',
    });
  });
});

describe('restoreToLibraryBulk (v2.6)', () => {
  it('exports marked rows back to the gallery and relinks them', async () => {
    seedStore([
      makeVideo({
        id: 'p1',
        uri: 'file://private/p1.mp4',
        storage: 'private',
        is_private: 1,
        folder_id: 'cam',
      }),
      makeVideo({
        id: 'h1',
        uri: 'file://vault/h1.mp4',
        storage: 'private',
        is_hidden: 1,
      }),
    ]);
    const outcome = await useLibraryStore.getState().restoreToLibraryBulk(['p1', 'h1']);
    expect(outcome).toEqual({ ok: 2, failed: 0, noPermission: false });
    expect(videosRepo.relinkToGallery).toHaveBeenCalledTimes(2);
    const state = useLibraryStore.getState();
    // Both rows relinked to fresh gallery asset ids; the old ids are gone.
    expect(state.videos.has('p1')).toBe(false);
    expect(state.videos.has('h1')).toBe(false);
    expect(state.videos.get('new-asset-1')).toMatchObject({
      storage: 'gallery',
      is_hidden: 0,
      is_private: 0,
    });
    expect(state.videos.get('new-asset-2')).toMatchObject({
      storage: 'gallery',
      is_hidden: 0,
      is_private: 0,
    });
  });

  it('leaves plain downloads alone (they are restored per-video, not in bulk)', async () => {
    seedStore([
      makeVideo({
        id: 'd1',
        uri: 'file://downloads/d1.mp4',
        storage: 'private',
        folder_id: 'downloads',
      }),
    ]);
    const outcome = await useLibraryStore.getState().restoreToLibraryBulk(['d1']);
    expect(outcome).toEqual({ ok: 0, failed: 0, noPermission: false });
    expect(videosRepo.relinkToGallery).not.toHaveBeenCalled();
  });

  it('flips legacy hidden gallery rows with a plain flag update', async () => {
    seedStore([makeVideo({ is_hidden: 1 })]);
    const outcome = await useLibraryStore.getState().restoreToLibraryBulk(['v1']);
    expect(outcome.ok).toBe(1);
    expect(videosRepo.setHidden).toHaveBeenCalledWith(fakeDb, 'v1', false);
    expect(useLibraryStore.getState().videos.get('v1')?.is_hidden).toBe(0);
  });
});

describe('app-only rows stay visible in their folder', () => {
  it('isLibraryVisible keeps them, folder counts include them, feeds play them', () => {
    seedStore([
      makeVideo({
        id: 'p1',
        uri: 'file://private/p1.mp4',
        storage: 'private',
        is_private: 1,
        folder_id: 'cam',
      }),
      makeVideo({ id: 'hid1', is_hidden: 1, uri: 'file://vault/hid1.mp4', storage: 'private' }),
      makeVideo({ id: 'cam2', folder_id: 'cam' }),
    ]);

    const p1 = useLibraryStore.getState().videos.get('p1')!;
    expect(isLibraryVisible(p1)).toBe(true);
    expect(isLibraryVisible(useLibraryStore.getState().videos.get('hid1')!)).toBe(false);

    // Folder counts: the marked video counts in ITS folder (not a pseudo one).
    const counts = computeFolderCounts(useLibraryStore.getState().videos);
    expect(counts['cam']).toEqual({ total: 2, unseen: 2 });
    expect(counts['private']).toBeUndefined();

    // The GENERAL feed (reels) plays app-only videos, not hidden ones.
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'general' });
    expect(store.getState().queue).toEqual(expect.arrayContaining(['p1', 'cam2']));
    expect(store.getState().queue).not.toContain('hid1');

    // The folder feed /feed/cam includes the marked video.
    store.getState().openFeed({ scope: 'folder', folderId: 'cam' });
    expect(store.getState().queue).toEqual(expect.arrayContaining(['p1', 'cam2']));
  });
});

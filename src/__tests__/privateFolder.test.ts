/**
 * v2.5 — private folder («الفيديوهات الخاصة») + bulk multi-select moves.
 *
 * Covers the shared bulk engine (moveVideosToArea) through its public store
 * actions, the one-dialog-for-the-batch gallery deletion, the rollback on
 * denial, restore-to-library and the feed visibility of private-folder rows.
 */

import * as videosRepo from '../data/videosRepo';
import * as foldersRepo from '../data/foldersRepo';
import { useLibraryStore, computeFolderCounts } from '../state/libraryStore';
import { createFeedStore } from '../state/feedStore';
import { isLibraryVisible } from '../domain/visibility';
import {
  PRIVATE_DISPLAY_NAME,
  PRIVATE_FOLDER_ID,
} from '../domain/folderMapping';
import type { VideoRow } from '../data/types';

jest.mock('../data/db', () => {
  const fakeDb = { __fake: true };
  return {
    openDatabase: jest.fn(async () => fakeDb),
    getDb: jest.fn(async () => fakeDb),
    resetDatabaseSingleton: jest.fn(),
  };
});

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
  insertPrivateVideo: jest.fn(async () => {}),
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

const fakeDb = { __fake: true } as unknown as never;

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
    watched_ms: 0,
    is_seen: 0,
    seen_at: null,
    liked: 0,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0,
    category: null,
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

describe('private folder constants', () => {
  it('the folder id/display name are stable', () => {
    expect(PRIVATE_FOLDER_ID).toBe('private');
    expect(PRIVATE_DISPLAY_NAME).toBe('الفيديوهات الخاصة');
  });
});

describe('moveVideosToPrivateBulk (gallery -> private folder)', () => {
  const privateStore = jest.requireMock('../services/privateStore');

  it('copies each file, flips each row and deletes the originals with ONE call', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4' }),
    ]);

    const outcome = await useLibraryStore.getState().moveVideosToPrivateBulk(['g1', 'g2']);

    expect(outcome).toEqual({ moved: 2, denied: false, failed: 0, noOp: 0, noPermission: false });
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledTimes(2);
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledWith('g1', 'g1.mp4', 'private');
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledWith('g2', 'g2.mp4', 'private');
    // THE core bulk promise: exactly ONE system dialog for the whole batch.
    expect(privateStore.deleteFromGallery).toHaveBeenCalledTimes(1);
    expect(privateStore.deleteFromGallery).toHaveBeenCalledWith(['g1', 'g2']);
    // The rows point at the private folder, stay non-hidden (reels-visible).
    const state = useLibraryStore.getState();
    expect(state.videos.get('g1')).toMatchObject({
      storage: 'private',
      is_hidden: 0,
      folder_id: PRIVATE_FOLDER_ID,
      uri: 'file://private/g1.mp4',
    });
    expect(state.videos.get('g2')?.folder_id).toBe(PRIVATE_FOLDER_ID);
    // The folder row is created (FK) and published.
    expect(foldersRepo.upsertFolders).toHaveBeenCalledWith(fakeDb, [
      expect.objectContaining({ id: PRIVATE_FOLDER_ID, display_name: PRIVATE_DISPLAY_NAME }),
    ]);
    expect(state.folders.get(PRIVATE_FOLDER_ID)?.display_name).toBe(PRIVATE_DISPLAY_NAME);
  });

  it('a denied system dialog rolls the whole gallery part back to the original folder', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4', folder_id: 'cam' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4', folder_id: 'cam' }),
    ]);
    (privateStore.deleteFromGallery as jest.Mock).mockRejectedValueOnce(new Error('denied'));

    const outcome = await useLibraryStore.getState().moveVideosToPrivateBulk(['g1', 'g2']);

    expect(outcome.denied).toBe(true);
    expect(outcome.moved).toBe(0);
    expect(videosRepo.revertToGallery).toHaveBeenCalledTimes(2);
    expect(videosRepo.revertToGallery).toHaveBeenCalledWith(fakeDb, 'g1', {
      uri: 'file://g1.mp4',
      filename: 'g1.mp4',
      isHidden: false,
      folderId: 'cam',
    });
    expect(privateStore.deletePrivateFile).toHaveBeenCalledWith('file://private/g1.mp4');
    expect(privateStore.deletePrivateFile).toHaveBeenCalledWith('file://private/g2.mp4');
    // Nothing changed in memory.
    const state = useLibraryStore.getState();
    expect(state.videos.get('g1')).toMatchObject({
      storage: 'gallery',
      folder_id: 'cam',
      uri: 'file://g1.mp4',
    });
    expect(state.videos.get('g2')?.storage).toBe('gallery');
  });

  it('a mixed batch: sandbox moves commit even when the gallery dialog is denied', async () => {
    seedStore([
      makeVideo({
        id: 'd1',
        filename: 'd1.mp4',
        uri: 'file://downloads/d1.mp4',
        storage: 'private',
        folder_id: 'downloads',
      }),
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4' }),
    ]);
    (privateStore.deleteFromGallery as jest.Mock).mockRejectedValueOnce(new Error('denied'));

    const outcome = await useLibraryStore.getState().moveVideosToPrivateBulk(['d1', 'g1']);

    // The download moved (rename, no dialog); the gallery row rolled back.
    expect(outcome.moved).toBe(1);
    expect(outcome.denied).toBe(true);
    expect(privateStore.moveWithinPrivate).toHaveBeenCalledWith(
      'file://downloads/d1.mp4',
      'd1.mp4',
      'private',
    );
    const state = useLibraryStore.getState();
    expect(state.videos.get('d1')).toMatchObject({
      storage: 'private',
      folder_id: PRIVATE_FOLDER_ID,
      uri: 'file://private/d1.mp4',
    });
    expect(state.videos.get('g1')?.storage).toBe('gallery');
  });

  it('rows already in the private folder are no-ops', async () => {
    seedStore([
      makeVideo({
        id: 'p1',
        uri: 'file://private/p1.mp4',
        storage: 'private',
        folder_id: PRIVATE_FOLDER_ID,
      }),
    ]);
    const outcome = await useLibraryStore.getState().moveVideosToPrivateBulk(['p1']);
    expect(outcome).toEqual({ moved: 0, denied: false, failed: 0, noOp: 1, noPermission: false });
    expect(privateStore.moveWithinPrivate).not.toHaveBeenCalled();
    expect(privateStore.deleteFromGallery).not.toHaveBeenCalled();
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

    const outcome = await useLibraryStore.getState().moveVideosToPrivateBulk(['bad', 'good']);

    expect(outcome.moved).toBe(1);
    expect(outcome.failed).toBe(1);
    // Only the successful copy's original is deleted.
    expect(privateStore.deleteFromGallery).toHaveBeenCalledWith(['good']);
    expect(useLibraryStore.getState().videos.get('bad')?.storage).toBe('gallery');
  });
});

describe('setVideoPrivate (single video from the reels More sheet)', () => {
  const privateStore = jest.requireMock('../services/privateStore');

  it('moves one gallery video and reports ok', async () => {
    seedStore([makeVideo()]);
    const outcome = await useLibraryStore.getState().setVideoPrivate('v1');
    expect(outcome).toBe('ok');
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledWith('v1', 'v1.mp4', 'private');
    expect(useLibraryStore.getState().videos.get('v1')?.folder_id).toBe(PRIVATE_FOLDER_ID);
  });

  it('is a no-op for a video already in the private folder', async () => {
    seedStore([
      makeVideo({
        storage: 'private',
        folder_id: PRIVATE_FOLDER_ID,
        uri: 'file://private/v1.mp4',
      }),
    ]);
    expect(await useLibraryStore.getState().setVideoPrivate('v1')).toBe('no-op');
  });

  it('denial maps to the denied outcome', async () => {
    seedStore([makeVideo()]);
    (privateStore.deleteFromGallery as jest.Mock).mockRejectedValueOnce(new Error('no'));
    expect(await useLibraryStore.getState().setVideoPrivate('v1')).toBe('denied');
  });
});

describe('hideVideosBulk (v2.5)', () => {
  const privateStore = jest.requireMock('../services/privateStore');

  it('bulk-hides with one gallery deletion call and keeps folder_id untouched', async () => {
    seedStore([
      makeVideo({ id: 'g1', filename: 'g1.mp4', uri: 'file://g1.mp4', folder_id: 'cam' }),
      makeVideo({ id: 'g2', filename: 'g2.mp4', uri: 'file://g2.mp4', folder_id: 'cam' }),
    ]);
    const outcome = await useLibraryStore.getState().hideVideosBulk(['g1', 'g2']);
    expect(outcome.moved).toBe(2);
    expect(privateStore.deleteFromGallery).toHaveBeenCalledTimes(1);
    expect(privateStore.deleteFromGallery).toHaveBeenCalledWith(['g1', 'g2']);
    const state = useLibraryStore.getState();
    // Vault semantics: hidden flag on, original folder kept.
    expect(state.videos.get('g1')).toMatchObject({ is_hidden: 1, folder_id: 'cam' });
    expect(state.videos.get('g2')?.is_hidden).toBe(1);
  });
});

describe('restoreToLibraryBulk (v2.5)', () => {
  it('exports private-folder rows back to the gallery and relinks them', async () => {
    seedStore([
      makeVideo({
        id: 'p1',
        uri: 'file://private/p1.mp4',
        storage: 'private',
        folder_id: PRIVATE_FOLDER_ID,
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
    expect(state.videos.get('new-asset-1')).toMatchObject({ storage: 'gallery', is_hidden: 0 });
    expect(state.videos.get('new-asset-2')).toMatchObject({ storage: 'gallery', is_hidden: 0 });
  });

  it('flips legacy hidden gallery rows with a plain flag update', async () => {
    seedStore([makeVideo({ is_hidden: 1 })]);
    const outcome = await useLibraryStore.getState().restoreToLibraryBulk(['v1']);
    expect(outcome.ok).toBe(1);
    expect(videosRepo.setHidden).toHaveBeenCalledWith(fakeDb, 'v1', false);
    expect(useLibraryStore.getState().videos.get('v1')?.is_hidden).toBe(0);
  });
});

describe('private-folder rows stay reels-visible', () => {
  it('isLibraryVisible keeps them, folder counts include them, feeds play them', () => {
    seedStore([
      makeVideo({
        id: 'p1',
        uri: 'file://private/p1.mp4',
        storage: 'private',
        folder_id: PRIVATE_FOLDER_ID,
      }),
      makeVideo({ id: 'hid1', is_hidden: 1, uri: 'file://vault/hid1.mp4', storage: 'private' }),
    ]);

    const p1 = useLibraryStore.getState().videos.get('p1')!;
    expect(isLibraryVisible(p1)).toBe(true);
    expect(isLibraryVisible(useLibraryStore.getState().videos.get('hid1')!)).toBe(false);

    // Folder counts: the private folder owns p1.
    const counts = computeFolderCounts(useLibraryStore.getState().videos);
    expect(counts[PRIVATE_FOLDER_ID]).toEqual({ total: 1, unseen: 1 });

    // The GENERAL feed (reels) plays private-folder videos, not hidden ones.
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'general' });
    expect(store.getState().queue).toEqual(['p1']);

    // The folder feed /feed/private works the same.
    store.getState().openFeed({ scope: 'folder', folderId: PRIVATE_FOLDER_ID });
    expect(store.getState().queue).toEqual(['p1']);
  });
});

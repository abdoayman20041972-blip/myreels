/**
 * Hardening: the library move/restore actions must RETURN a failure outcome
 * when storage or the DB dies mid-action, never throw out to the caller.
 */

import * as videosRepo from '../data/videosRepo';
import { openDatabase } from '../data/db';
import { useLibraryStore } from '../state/libraryStore';
import type { VideoRow } from '../data/types';

const mockFakeDb = {
  __fake: true,
  withTransactionAsync: async (fn: () => Promise<void>) => fn(),
};

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockFakeDb),
}));

jest.mock('../data/videosRepo', () => ({
  setWatchProgress: jest.fn(async () => {}),
  recordWatchEvent: jest.fn(async () => {}),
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
  setCustomName: jest.fn(async () => {}),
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

jest.mock('../services/privateStore', () => ({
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
  exportPrivateToGallery: jest.fn(async (uri: string) => ({
    id: 'new-asset-1',
    uri: 'content://media/new-asset-1',
    filename: 'v1.mp4',
    duration: 30,
    width: 1080,
    height: 1920,
    creationTime: 111,
    modificationTime: 222,
    albumId: 'album-9',
    localUri: uri,
  })),
  privateFileExists: jest.fn(() => true),
}));

jest.mock('../services/videoCrypto', () => ({
  materializePlain: jest.fn(async () => ({ ok: false, reason: 'error', message: 'x' })),
}));

jest.mock('../services/deleteRecovery', () => ({
  journalPendingDeletes: jest.fn(async () => {}),
  removePendingDeletes: jest.fn(async () => {}),
}));

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: { lastSyncAt: 'last_sync_at' },
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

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
  (openDatabase as jest.Mock).mockImplementation(async () => mockFakeDb);
}

const dbDown = () => (openDatabase as jest.Mock).mockRejectedValueOnce(new Error('db down'));

describe('library move actions never throw', () => {
  it('setVideoHidden(hide) returns error when the DB is unreachable', async () => {
    seedStore([makeVideo()]);
    dbDown();
    await expect(useLibraryStore.getState().setVideoHidden('v1', true)).resolves.toBe('error');
  });

  it('setVideoAppOnly returns error when the DB is unreachable', async () => {
    seedStore([makeVideo()]);
    dbDown();
    await expect(useLibraryStore.getState().setVideoAppOnly('v1')).resolves.toBe('error');
  });

  it('setVideoHidden(unhide legacy gallery row) returns error when the DB is unreachable', async () => {
    seedStore([makeVideo({ is_hidden: 1 })]);
    dbDown();
    await expect(useLibraryStore.getState().setVideoHidden('v1', false)).resolves.toBe('error');
    // state was NOT flipped
    expect(useLibraryStore.getState().videos.get('v1')?.is_hidden).toBe(1);
  });

  it('restoreToLibraryBulk returns an outcome (no throw) when the DB is unreachable', async () => {
    seedStore([makeVideo({ is_hidden: 1 })]);
    dbDown();
    await expect(useLibraryStore.getState().restoreToLibraryBulk(['v1'])).resolves.toEqual({
      ok: 0,
      failed: 0,
      noPermission: false,
    });
  });

  it('restoreToLibraryBulk counts a failed flag flip and keeps going', async () => {
    seedStore([makeVideo({ is_hidden: 1 })]);
    (videosRepo.setHidden as jest.Mock).mockRejectedValueOnce(new Error('write failed'));
    await expect(useLibraryStore.getState().restoreToLibraryBulk(['v1'])).resolves.toEqual({
      ok: 0,
      failed: 1,
      noPermission: false,
    });
  });

  it('setVideoHidden(unhide vault row) returns error when the export throws', async () => {
    seedStore([
      makeVideo({ storage: 'private' as const, is_hidden: 1, uri: 'file:///vault/v1.mp4' }),
    ]);
    await expect(useLibraryStore.getState().setVideoHidden('v1', false)).resolves.toBe('error');
  });
});

/**
 * Store write-through consistency tests (plan 8.2) with DB mocks.
 */

import * as videosRepo from '../data/videosRepo';
import * as settingsRepo from '../data/settingsRepo';
import { useLibraryStore } from '../state/libraryStore';
import { useSettingsStore } from '../state/settingsStore';
import { useUiStore } from '../state/uiStore';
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
  resetWatchHistory: jest.fn(async () => {}),
  getAllVideos: jest.fn(async () => []),
}));

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    muted: 'muted',
    lastSyncAt: 'last_sync_at',
    hapticsEnabled: 'haptics_enabled',
    defaultSpeed: 'default_speed',
    hideWatched: 'hide_watched',
  },
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

const fakeDb = { __fake: true } as unknown as never;

function makeVideo(overrides: Partial<VideoRow> = {}): VideoRow {
  return {
    id: 'v1',
    uri: 'file://v1.mp4',
    filename: 'v1.mp4',
    folder_id: 'f1',
    duration_ms: 20000,
    width: 1080,
    height: 1920,
    file_created_at: 100,
    file_modified_at: 100,
    added_to_library_at: 100,
    is_missing: 0,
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

describe('libraryStore write-through', () => {
  beforeEach(() => {
    seedStore([makeVideo()]);
  });

  it('toggleLike writes DB then updates state (both directions)', async () => {
    await useLibraryStore.getState().toggleLike('v1');
    expect(videosRepo.setLiked).toHaveBeenCalledWith(fakeDb, 'v1', true, expect.any(Number));
    expect(useLibraryStore.getState().videos.get('v1')?.liked).toBe(1);

    await useLibraryStore.getState().toggleLike('v1');
    expect(videosRepo.setLiked).toHaveBeenLastCalledWith(fakeDb, 'v1', false, null);
    expect(useLibraryStore.getState().videos.get('v1')?.liked).toBe(0);
  });

  it('addWatchTime accumulates and marks seen once (threshold 16s for 20s video)', async () => {
    await useLibraryStore.getState().addWatchTime('v1', 5000);
    expect(videosRepo.setWatchProgress).toHaveBeenCalledWith(fakeDb, 'v1', 5000, false);
    expect(useLibraryStore.getState().videos.get('v1')?.watched_ms).toBe(5000);
    expect(useLibraryStore.getState().videos.get('v1')?.is_seen).toBe(0);

    await useLibraryStore.getState().addWatchTime('v1', 11000); // total 16000 >= 16000
    expect(videosRepo.setWatchProgress).toHaveBeenLastCalledWith(fakeDb, 'v1', 16000, true);
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row?.is_seen).toBe(1);
    expect(row?.seen_at).not.toBeNull();

    // seen never auto-reverts even if watched decreases (not possible) or resets
    await useLibraryStore.getState().addWatchTime('v1', 500);
    expect(useLibraryStore.getState().videos.get('v1')?.is_seen).toBe(1);
  });

  it('setPlaybackRate writes per video and marks it customized', async () => {
    await useLibraryStore.getState().setPlaybackRate('v1', 1.5);
    expect(videosRepo.setPlaybackRate).toHaveBeenCalledWith(fakeDb, 'v1', 1.5);
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row?.playback_rate).toBe(1.5);
    expect(row?.playback_rate_custom).toBe(1);
  });

  it('markUnseen resets watched/seen in DB and state', async () => {
    seedStore([makeVideo({ watched_ms: 9999, is_seen: 1, seen_at: 123 })]);
    await useLibraryStore.getState().markUnseen('v1');
    expect(videosRepo.markUnseen).toHaveBeenCalledWith(fakeDb, 'v1');
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row).toMatchObject({ watched_ms: 0, is_seen: 0, seen_at: null });
  });

  it('resetWatchHistory clears seen for all videos; likes untouched', async () => {
    seedStore([
      makeVideo({ id: 'a', is_seen: 1, liked: 1, liked_at: 5 }),
      makeVideo({ id: 'b', watched_ms: 500 }),
    ]);
    await useLibraryStore.getState().resetWatchHistory();
    expect(videosRepo.resetWatchHistory).toHaveBeenCalledWith(fakeDb);
    const videos = useLibraryStore.getState().videos;
    expect(videos.get('a')).toMatchObject({ is_seen: 0, watched_ms: 0, liked: 1 });
    expect(videos.get('b')).toMatchObject({ is_seen: 0, watched_ms: 0 });
  });

  it('unknown video id is a no-op', async () => {
    await useLibraryStore.getState().toggleLike('nope');
    expect(videosRepo.setLiked).not.toHaveBeenCalled();
  });
});

describe('settingsStore persistence', () => {
  it('hydrate reads muted=false by default', async () => {
    (settingsRepo.getSetting as jest.Mock).mockResolvedValueOnce(null);
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().muted).toBe(false);
    expect(useSettingsStore.getState().hydrated).toBe(true);
  });

  it('hydrate reads muted=true from DB', async () => {
    (settingsRepo.getSetting as jest.Mock).mockResolvedValueOnce('1');
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().muted).toBe(true);
  });

  it('setMuted persists the value', async () => {
    await useSettingsStore.getState().setMuted(true);
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(
      expect.anything(),
      'muted',
      '1',
    );
    expect(useSettingsStore.getState().muted).toBe(true);
  });

  it('hydrate reads the Phase 2 settings (haptics/speed/hideWatched)', async () => {
    // hydrate reads in a fixed order: muted, haptics, default speed, hide watched.
    const getSetting = settingsRepo.getSetting as jest.Mock;
    getSetting
      .mockResolvedValueOnce(null) // muted -> default false
      .mockResolvedValueOnce('0') // haptics -> off
      .mockResolvedValueOnce('1.25') // default speed
      .mockResolvedValueOnce('1'); // hide watched
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.muted).toBe(false);
    expect(s.hapticsEnabled).toBe(false);
    expect(s.defaultSpeed).toBe(1.25);
    expect(s.hideWatched).toBe(true);
  });

  it('hydrate falls back to 1x on a corrupt stored speed', async () => {
    const getSetting = settingsRepo.getSetting as jest.Mock;
    getSetting
      .mockResolvedValueOnce(null) // muted
      .mockResolvedValueOnce(null) // haptics
      .mockResolvedValueOnce('not-a-number') // speed
      .mockResolvedValueOnce(null); // hide watched
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().defaultSpeed).toBe(1);
  });

  it('Phase 2 setters persist their values', async () => {
    await useSettingsStore.getState().setHapticsEnabled(false);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'haptics_enabled',
      '0',
    );

    await useSettingsStore.getState().setDefaultSpeed(1.5);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'default_speed',
      '1.5',
    );

    await useSettingsStore.getState().setHideWatched(true);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'hide_watched',
      '1',
    );

    const s = useSettingsStore.getState();
    expect(s.hapticsEnabled).toBe(false);
    expect(s.defaultSpeed).toBe(1.5);
    expect(s.hideWatched).toBe(true);
  });
});

describe('uiStore', () => {
  it('sheet open/close and clean mode toggle', () => {
    useUiStore.getState().openSheet('comments', 'v1');
    expect(useUiStore.getState().activeSheet).toBe('comments');
    expect(useUiStore.getState().sheetVideoId).toBe('v1');
    useUiStore.getState().closeSheet();
    expect(useUiStore.getState().activeSheet).toBe(null);

    useUiStore.getState().toggleCleanMode();
    expect(useUiStore.getState().cleanMode).toBe(true);
    useUiStore.getState().toggleCleanMode();
    expect(useUiStore.getState().cleanMode).toBe(false);
  });

  it('toast shows and hides', () => {
    useUiStore.getState().showToast('test');
    expect(useUiStore.getState().toast?.message).toBe('test');
    useUiStore.getState().hideToast();
    expect(useUiStore.getState().toast).toBe(null);
  });
});

describe('comment counts', () => {
  it('bump up and down', () => {
    seedStore([makeVideo()]);
    useLibraryStore.getState().bumpCommentCount('v1', 1);
    useLibraryStore.getState().bumpCommentCount('v1', 1);
    expect(useLibraryStore.getState().commentCounts['v1']).toBe(2);
    useLibraryStore.getState().bumpCommentCount('v1', -2);
    expect(useLibraryStore.getState().commentCounts['v1']).toBeUndefined();
  });
});

describe('folder counts (derived)', () => {
  it('counts exclude missing and split seen/unseen', () => {
    const { computeFolderCounts, computePseudoCounts } = require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'a', is_seen: 0 }),
      makeVideo({ id: 'b', is_seen: 1 }),
      makeVideo({ id: 'c', is_missing: 1 }),
    ]);
    const counts = computeFolderCounts(useLibraryStore.getState().videos);
    expect(counts['f1']).toEqual({ total: 2, unseen: 1 });
    const pseudo = computePseudoCounts(useLibraryStore.getState().videos);
    expect(pseudo.all).toEqual({ total: 2, unseen: 1 });
    expect(pseudo.liked).toEqual({ total: 0, unseen: 0 });
  });
});

describe('home-tab unseen badge (Phase 3)', () => {
  it('is undefined when there is nothing unseen', () => {
    const { unseenBadgeLabel } = require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'a', is_seen: 1 }),
      makeVideo({ id: 'b', is_seen: 0, is_missing: 1 }), // missing unseen does not count
    ]);
    expect(unseenBadgeLabel(useLibraryStore.getState().videos)).toBeUndefined();
  });

  it('counts unseen non-missing videos', () => {
    const { unseenBadgeLabel } = require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'a', is_seen: 0 }),
      makeVideo({ id: 'b', is_seen: 0 }),
      makeVideo({ id: 'c', is_seen: 1 }),
    ]);
    expect(unseenBadgeLabel(useLibraryStore.getState().videos)).toBe('2');
  });

  it('caps at 99+ and stays a short label for huge libraries', () => {
    const { unseenBadgeLabel } = require('../state/libraryStore');
    const many = Array.from({ length: 500 }, (_, i) =>
      makeVideo({ id: `v${i}`, is_seen: i % 2 === 0 ? 0 : 1 }),
    );
    // 250 unseen — the label must cap, not grow with the library.
    expect(unseenBadgeLabel(new Map(many.map((v) => [v.id, v])))).toBe('99+');
  });
});

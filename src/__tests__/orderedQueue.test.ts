/**
 * v6.3 — SEQUENTIAL PLAYBACK tests (user requests #1 + #2).
 *
 *  1. Tapping a SEARCH result plays the whole result list back-to-back, in
 *     the exact displayed order.
 *  2. Tapping cell #5 of a folder grid plays #4 before it and #6 after it —
 *     the feed mirrors the grid, not a re-sorted queue.
 *
 * Covers the pure domain helpers (filterOrderedIds, orderedStartIndex), the
 * pendingQueue handoff singleton, and the feedStore's ordered-queue path
 * (natural start index, frozen snapshot, no sync insertions, rebuild keeps
 * the snapshot, graceful fallback when the snapshot is empty).
 */

import { useLibraryStore } from '../state/libraryStore';
import { useSettingsStore } from '../state/settingsStore';
import { createFeedStore } from '../state/feedStore';
import {
  peekPendingFeedQueue,
  stagePendingFeedQueue,
  takePendingFeedQueue,
} from '../state/pendingQueue';
import {
  filterOrderedIds,
  orderedStartIndex,
  type QueueVideo,
} from '../domain/feedOrder';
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

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    lastSyncAt: 'last_sync_at',
    hideWatched: 'hide_watched',
    defaultSpeed: 'default_speed',
    hapticsEnabled: 'haptics_enabled',
    accentColor: 'accent_color',
    progressThickness: 'progress_thickness',
    showFolderChip: 'show_folder_chip',
    showFilename: 'show_filename',
    hiddenPwHash: 'hidden_pw_hash',
    hiddenBiometricUnlock: 'hidden_biometric_unlock',
    hiddenFolderVisible: 'hidden_folder_visible',
    dailyDeleteEnabled: 'daily_delete_enabled',
    edgeGesturesEnabled: 'edge_gestures_enabled',
    blockScreenshots: 'block_screenshots',
    autoScrollEnabled: 'auto_scroll_enabled',
    pipEnabled: 'pip_enabled',
    appLockPinSalt: 'app_lock_pin_salt',
    appLockPinHash: 'app_lock_pin_hash',
    iconStyle: 'icon_style',
  },
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
}));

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

function qv(overrides: Partial<QueueVideo> = {}): QueueVideo {
  return {
    id: 'v1',
    isMissing: false,
    isHidden: false,
    isSeen: false,
    liked: false,
    likedAt: null,
    seenAt: null,
    fileCreatedAt: 100,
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

// ---------------------------------------------------------------------------
// Pure domain: filterOrderedIds
// ---------------------------------------------------------------------------

describe('filterOrderedIds (v6.3 — the display order IS the playback order)', () => {
  it('keeps the staged order EXACTLY (no re-sorting, no unseen/seen split)', () => {
    const map = new Map<string, QueueVideo>([
      ['a', qv({ id: 'a', isSeen: false, fileCreatedAt: 100 })],
      ['b', qv({ id: 'b', isSeen: true, fileCreatedAt: 50 })],
      ['c', qv({ id: 'c', isSeen: false, fileCreatedAt: 900 })],
    ]);
    expect(filterOrderedIds(map, ['b', 'c', 'a'], 'folder')).toEqual(['b', 'c', 'a']);
  });

  it('drops unknown and missing ids without shifting the rest', () => {
    const map = new Map<string, QueueVideo>([
      ['a', qv({ id: 'a' })],
      ['b', qv({ id: 'b', isMissing: true })],
      ['c', qv({ id: 'c' })],
    ]);
    expect(filterOrderedIds(map, ['a', 'gone', 'b', 'c'], 'folder')).toEqual(['a', 'c']);
  });

  it('hidden videos stay ONLY in the hidden scope; other scopes exclude them', () => {
    const map = new Map<string, QueueVideo>([
      ['vis', qv({ id: 'vis' })],
      ['hid', qv({ id: 'hid', isHidden: true })],
    ]);
    expect(filterOrderedIds(map, ['vis', 'hid'], 'folder')).toEqual(['vis']);
    expect(filterOrderedIds(map, ['vis', 'hid'], 'general')).toEqual(['vis']);
    expect(filterOrderedIds(map, ['hid', 'vis'], 'hidden')).toEqual(['hid']);
  });

  it('never plays the same id twice (dedupe)', () => {
    const map = new Map<string, QueueVideo>([['a', qv({ id: 'a' })]]);
    expect(filterOrderedIds(map, ['a', 'a', 'a'], 'folder')).toEqual(['a']);
  });
});

// ---------------------------------------------------------------------------
// Pure domain: orderedStartIndex (play #5 -> #4 before it, #6 after it)
// ---------------------------------------------------------------------------

describe('orderedStartIndex (v6.3 — natural position)', () => {
  it('keeps the tapped video at its own slot', () => {
    expect(orderedStartIndex(['a', 'b', 'c', 'd', 'e'], 'c')).toBe(2);
  });

  it('falls back to the top for a missing/unknown start id', () => {
    expect(orderedStartIndex(['a', 'b', 'c'], 'zzz')).toBe(0);
  });

  it('no start id -> the first cell', () => {
    expect(orderedStartIndex(['a', 'b'], null)).toBe(0);
    expect(orderedStartIndex(['a', 'b'], undefined)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// pendingQueue — the launcher -> feed handoff
// ---------------------------------------------------------------------------

describe('pendingQueue (v6.3 — one-shot handoff)', () => {
  it('take returns the staged ids and clears the slot', () => {
    stagePendingFeedQueue(['x', 'y']);
    expect(takePendingFeedQueue()).toEqual({ ids: ['x', 'y'] });
    expect(takePendingFeedQueue()).toBeNull();
  });

  it('peek reads without consuming; take is what clears it', () => {
    stagePendingFeedQueue(['x']);
    expect(peekPendingFeedQueue()).toEqual({ ids: ['x'] });
    expect(peekPendingFeedQueue()).toEqual({ ids: ['x'] });
    expect(takePendingFeedQueue()).toEqual({ ids: ['x'] });
    expect(peekPendingFeedQueue()).toBeNull();
  });

  it('staging again replaces the previous payload', () => {
    stagePendingFeedQueue(['old']);
    stagePendingFeedQueue(['new']);
    expect(takePendingFeedQueue()).toEqual({ ids: ['new'] });
  });

  it('staging copies the input array (later mutation cannot leak in)', () => {
    const ids = ['a'];
    stagePendingFeedQueue(ids);
    ids.push('b');
    expect(takePendingFeedQueue()).toEqual({ ids: ['a'] });
  });
});

// ---------------------------------------------------------------------------
// feedStore — the ordered-queue path
// ---------------------------------------------------------------------------

describe('feedStore orderedIds (v6.3 — search results / folder grid order)', () => {
  it('plays the staged list in order and starts at the tapped video slot', () => {
    seedStore([
      makeVideo({ id: 's1', folder_id: 'f1', file_created_at: 300 }),
      makeVideo({ id: 's2', folder_id: 'f2', file_created_at: 200 }),
      makeVideo({ id: 's3', folder_id: 'f1', file_created_at: 100 }),
      makeVideo({ id: 's4', folder_id: 'f3', file_created_at: 400 }),
    ]);
    const store = createFeedStore();
    // A search across folders; the grid shows s4,s1,s2,s3 (newest first) and
    // the user taps the THIRD cell (s2).
    store.getState().openFeed({
      scope: 'folder',
      folderId: 'f2',
      startVideoId: 's2',
      orderedIds: ['s4', 's1', 's2', 's3'],
    });
    expect(store.getState().queue).toEqual(['s4', 's1', 's2', 's3']);
    expect(store.getState().activeIndex).toBe(2);
    expect(store.getState().orderedIds).toEqual(['s4', 's1', 's2', 's3']);
  });

  it('a folder tap mirrors the grid: unseen/seen and folder-mates do NOT reorder it', () => {
    seedStore([
      makeVideo({ id: 'g1', folder_id: 'f1', is_seen: 1, seen_at: 5, file_created_at: 900 }),
      makeVideo({ id: 'g2', folder_id: 'f1', is_seen: 0, file_created_at: 100 }),
      makeVideo({ id: 'other', folder_id: 'f2', is_seen: 0, file_created_at: 999 }),
    ]);
    const store = createFeedStore();
    // Grid order (name/oldest/custom — whatever the user chose): g1 then g2.
    store.getState().openFeed({
      scope: 'folder',
      folderId: 'f1',
      startVideoId: 'g2',
      orderedIds: ['g1', 'g2'],
    });
    expect(store.getState().queue).toEqual(['g1', 'g2']);
    expect(store.getState().activeIndex).toBe(1); // g2 keeps slot 2 — g1 is one swipe down
  });

  it('the staged snapshot is FROZEN: sync arrivals never jump into it', () => {
    seedStore([
      makeVideo({ id: 'a', folder_id: 'f1' }),
      makeVideo({ id: 'b', folder_id: 'f1' }),
    ]);
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'folder', folderId: 'f1', orderedIds: ['a', 'b'] });
    seedStore([
      makeVideo({ id: 'a', folder_id: 'f1' }),
      makeVideo({ id: 'b', folder_id: 'f1' }),
      makeVideo({ id: 'fresh', folder_id: 'f1', file_created_at: 9999 }),
    ]);
    store.getState().insertNewVideos(['fresh']);
    expect(store.getState().queue).toEqual(['a', 'b']);
  });

  it('rebuild re-filters the SAME snapshot (deleted rows drop, order stays)', () => {
    seedStore([
      makeVideo({ id: 'a', folder_id: 'f1' }),
      makeVideo({ id: 'b', folder_id: 'f1' }),
      makeVideo({ id: 'c', folder_id: 'f1' }),
    ]);
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'folder', folderId: 'f1', orderedIds: ['c', 'a', 'b'] });
    // 'a' got deleted from the device while the feed was open.
    seedStore([
      makeVideo({ id: 'a', folder_id: 'f1', is_missing: 1 }),
      makeVideo({ id: 'b', folder_id: 'f1' }),
      makeVideo({ id: 'c', folder_id: 'f1' }),
    ]);
    store.getState().rebuild();
    expect(store.getState().queue).toEqual(['c', 'b']);
    expect(store.getState().activeIndex).toBe(0);
  });

  it('an all-gone snapshot opens an EMPTY feed, not the scope queue', () => {
    // 8.2.1 — this used to fall back to the scope rules "rather than showing an
    // empty feed". That fallback is what made the filters lie: opening the
    // player from a grid filtered to «غير مشاهد» in a folder where everything
    // is watched played the WHOLE folder instead, seen videos and all. A list
    // the caller decided is the list, empty included.
    seedStore([
      makeVideo({ id: 'a', folder_id: 'f1' }),
      makeVideo({ id: 'b', folder_id: 'f1', file_created_at: 200 }),
    ]);
    const store = createFeedStore();
    store.getState().openFeed({
      scope: 'folder',
      folderId: 'f1',
      orderedIds: ['deleted-1', 'deleted-2'],
    });
    expect(store.getState().queue).toEqual([]);
    expect(store.getState().orderedIds).toEqual(['deleted-1', 'deleted-2']);
  });

  it('the hidden scope keeps hidden rows in a staged order', () => {
    seedStore([
      makeVideo({ id: 'h1', is_hidden: 1 }),
      makeVideo({ id: 'h2', is_hidden: 1 }),
      makeVideo({ id: 'vis', is_hidden: 0 }),
    ]);
    const store = createFeedStore();
    store.getState().openFeed({
      scope: 'hidden',
      startVideoId: 'h2',
      orderedIds: ['h1', 'h2', 'vis'],
    });
    expect(store.getState().queue).toEqual(['h1', 'h2']);
    expect(store.getState().activeIndex).toBe(1);
  });

  it('reset() clears the ordered snapshot with everything else', () => {
    seedStore([makeVideo({ id: 'a', folder_id: 'f1' })]);
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'folder', folderId: 'f1', orderedIds: ['a'] });
    store.getState().reset();
    expect(store.getState().orderedIds).toBeNull();
    expect(store.getState().queue).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// settingsStore — autoScroll default (request #1: videos play back-to-back)
// ---------------------------------------------------------------------------

describe('autoScrollEnabled default (v6.3 — ON)', () => {
  it('defaults to ON so feeds advance video-after-video without setup', () => {
    // Not yet hydrated: the optimistic initial state.
    expect(useSettingsStore.getState().autoScrollEnabled).toBe(true);
  });
});

import { FOLDER_SORT_OPTIONS } from '../domain/advancedSort';
import { buildFolderGridOrder } from '../domain/folderGridOrder';
import { filterOrderedIds, orderedStartIndex, type QueueVideo } from '../domain/feedOrder';
import { LIBRARY_FILTERS, videoMatchesLibraryFilter } from '../domain/libraryFilter';
import { partitionAppOnly } from '../domain/videoSort';
import type { VideoRow } from '../data/types';
import { createFeedStore } from '../state/feedStore';
import { useLibraryStore } from '../state/libraryStore';

/**
 * 8.2.1 — GRID ORDER === FEED ORDER, for every sort mode and every filter.
 *
 * What he hit: he picked an order, opened a video and swiped, and the player
 * ran a different order from the grid. The screen built ONE flat sorted list
 * and handed it to two consumers, and the grid does not draw that list as-is:
 * with `separateAppOnly` it draws the gallery rows, a divider, then the
 * «خاص بالتطبيق» rows. The feed was staged from the flat list, so in a mixed
 * folder the two orders disagreed.
 *
 * These tests pin the whole chain for all 9 sort modes x 3 filters:
 *   buildFolderGridOrder (the grid's list)
 *     -> the grid's own partition is a NO-OP on it (so that IS what it draws)
 *     -> filterOrderedIds keeps it exactly (that IS what the feed plays)
 *     -> the tapped video's index is its index in that list.
 */

const base: VideoRow = {
  id: 'v0',
  uri: 'content://v0',
  filename: 'v0.mp4',
  folder_id: 'f1',
  storage: 'gallery',
  duration_ms: 10_000,
  width: 1080,
  height: 1920,
  file_created_at: 1,
  file_modified_at: 1,
  added_to_library_at: 1,
  is_missing: 0,
  is_hidden: 0,
  is_private: 0,
  watched_ms: 0,
  is_seen: 1,
  seen_at: null,
  liked: 0,
  liked_at: null,
  playback_rate: 1,
  playback_rate_custom: 0,
  category: null,
  custom_name: null,
};

/** A folder that mixes every axis the two code paths used to disagree on. */
const videos: VideoRow[] = [
  { ...base, id: 'a', file_created_at: 100, duration_ms: 5_000, is_seen: 1, liked: 0 },
  { ...base, id: 'b', file_created_at: 200, duration_ms: 9_000, is_seen: 0, liked: 1 },
  {
    ...base,
    id: 'c',
    file_created_at: 300,
    duration_ms: 7_000,
    is_seen: 0,
    liked: 0,
    is_private: 1,
    storage: 'private',
  },
  { ...base, id: 'd', file_created_at: 400, duration_ms: 3_000, is_seen: 1, liked: 1 },
  {
    ...base,
    id: 'e',
    file_created_at: 500,
    duration_ms: 12_000,
    is_seen: 0,
    liked: 1,
    is_private: 1,
    storage: 'private',
  },
  { ...base, id: 'f', file_created_at: 600, duration_ms: 1_000, is_seen: 1, liked: 0 },
];

const watchTotals = new Map([
  ['a', 5_000],
  ['b', 1_000],
  ['c', 9_000],
  ['d', 0],
  ['e', 3_000],
  ['f', 7_000],
]);

const toQueueVideo = (v: VideoRow): QueueVideo => ({
  id: v.id,
  isMissing: v.is_missing === 1,
  isHidden: v.is_hidden === 1,
  isSeen: v.is_seen === 1,
  isEncrypted: v.is_encrypted === 1,
  liked: v.liked === 1,
  likedAt: v.liked_at,
  seenAt: v.seen_at,
  fileCreatedAt: v.file_created_at,
});

const queueMap = new Map(videos.map((v) => [v.id, toQueueVideo(v)]));

describe('the grid order is the feed order, for every sort mode and filter', () => {
  for (const sort of FOLDER_SORT_OPTIONS) {
    for (const filter of LIBRARY_FILTERS) {
      it(`${sort} / ${filter}`, () => {
        const grid = buildFolderGridOrder(videos, filter, sort, { watchTotals, seed: 1234 });
        const ids = grid.map((v) => v.id);

        // 1. The list is the one the GRID draws: its own partition of it is a
        //    no-op, so the rendered order (regular, divider, app-only) is this.
        const { regular, appOnly } = partitionAppOnly(grid);
        expect([...regular, ...appOnly].map((v) => v.id)).toEqual(ids);

        // 2. The list is the one the FEED plays: its own transform keeps the
        //    ids exactly, in this order.
        expect(filterOrderedIds(queueMap, ids, 'folder')).toEqual(ids);

        // 3. The tapped video keeps its position: play #i, swipe back to #i-1.
        ids.forEach((id, index) => {
          expect(orderedStartIndex(ids, id)).toBe(index);
        });
      });
    }
  }

  it('is deterministic for a given seed, so both consumers shuffle alike', () => {
    const first = buildFolderGridOrder(videos, 'all', 'random', { seed: 99 }).map((v) => v.id);
    const second = buildFolderGridOrder(videos, 'all', 'random', { seed: 99 }).map((v) => v.id);
    expect(second).toEqual(first);
  });
});

describe('every filter returns exactly its videos, and nothing when none match', () => {
  it('«غير مشاهد» is exactly the unseen rows', () => {
    const out = buildFolderGridOrder(videos, 'unseen', 'newest', {});
    expect(out.map((v) => v.id).sort()).toEqual(['b', 'c', 'e']);
    expect(out.every((v) => v.is_seen === 0)).toBe(true);
  });

  it('«المعجب بها» is exactly the liked rows', () => {
    const out = buildFolderGridOrder(videos, 'liked', 'newest', {});
    expect(out.map((v) => v.id).sort()).toEqual(['b', 'd', 'e']);
    expect(out.every((v) => v.liked === 1)).toBe(true);
  });

  it('«الكل» keeps everything', () => {
    expect(buildFolderGridOrder(videos, 'all', 'newest', {}).length).toBe(videos.length);
  });

  it('an empty result is EMPTY, not a fallback to everything', () => {
    const allSeen = videos.map((v) => ({ ...v, is_seen: 1 as const }));
    expect(buildFolderGridOrder(allSeen, 'unseen', 'newest', {})).toEqual([]);

    const noneLiked = videos.map((v) => ({ ...v, liked: 0 as const }));
    expect(buildFolderGridOrder(noneLiked, 'liked', 'newest', {})).toEqual([]);
  });

  it('the predicate itself is the one the count uses', () => {
    for (const v of videos) {
      expect(videoMatchesLibraryFilter(v, 'unseen')).toBe(v.is_seen === 0);
      expect(videoMatchesLibraryFilter(v, 'liked')).toBe(v.liked === 1);
      expect(videoMatchesLibraryFilter(v, 'all')).toBe(true);
    }
  });
});

describe('the feed never falls back to the whole folder', () => {
  beforeEach(() => {
    useLibraryStore.setState({
      videos: new Map(videos.map((v) => [v.id, v])),
      folders: new Map(),
      commentCounts: {},
    } as never);
  });

  it('an EMPTY staged list opens an empty queue, not the folder', () => {
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'folder', folderId: 'f1', orderedIds: [] });
    expect(store.getState().queue).toEqual([]);
    expect(store.getState().orderedIds).toEqual([]);
  });

  it('a staged list whose videos all vanished also stays empty', () => {
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'folder', folderId: 'f1', orderedIds: ['gone-1', 'gone-2'] });
    expect(store.getState().queue).toEqual([]);
  });

  it('no staged list at all still builds the scope queue (unchanged)', () => {
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'folder', folderId: 'f1', orderedIds: null });
    expect(store.getState().queue.length).toBe(videos.length);
  });

  it('a staged list is played exactly, in its own order', () => {
    const store = createFeedStore();
    const ids = ['f', 'a', 'e'];
    store.getState().openFeed({ scope: 'folder', folderId: 'f1', startVideoId: 'a', orderedIds: ids });
    expect(store.getState().queue).toEqual(ids);
    // Tapped «a», the second item: the player opens at its own position.
    expect(store.getState().activeIndex).toBe(1);
  });
});

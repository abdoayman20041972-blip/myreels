import { render, act } from '@testing-library/react-native';
import { FlatList } from 'react-native';
import { FeedList } from '../features/feed/FeedList';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';
import { useLibraryStore } from '../state/libraryStore';
import type { VideoRow } from '../data/types';

/**
 * v6.10.x (تقرير المرحلة 4، V-04) — queue-shrink scroll sync.
 *
 * The report's reproduction: delete/hide the LAST video of the queue while
 * it is the active one. removeFromQueue clamps activeIndex back, but the
 * pager stayed at the old offset — which the shifted END_SENTINEL now
 * occupies — so the EndOfFeedCard covered the screen while the PREVIOUS
 * video played audibly behind it.
 *
 * The fix: a FeedList effect re-syncs scrollToOffset to the (clamped)
 * activeIndex whenever the queue shrinks. These tests render the REAL
 * FeedList (VideoItem + PowerGestureLayer stubbed — their behavior is
 * covered by their own suites) and spy on FlatList.scrollToOffset.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
}));

// The power layer is a passthrough here: its gesture gates have their own
// suite (powerGestures.test.tsx).
jest.mock('../features/feed/PowerGestureLayer', () => ({
  PowerGestureLayer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('../features/feed/VideoItem', () => ({
  VideoItem: ({ videoId }: { videoId: string }) => {
    const RN = jest.requireActual('react-native');
    return <RN.View testID={`item-${videoId}`} />;
  },
}));

jest.mock('../features/feed/EndOfFeedCard', () => {
  const RN = jest.requireActual('react-native');
  return {
    EndOfFeedCard: () => <RN.View testID="end-card" />,
    EmptyScopeCard: () => <RN.View />,
  };
});

// RNGH's LegacyFlatList wraps RN's FlatList with ref delegation; swapping in
// the plain RN component lets the test spy on the prototype method the
// wrapper forwards to. (Required INSIDE the factory: jest hoists mocks.)
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  const RN = jest.requireActual('react-native');
  return {
    ...actual,
    LegacyFlatList: RN.FlatList,
  };
});

function makeVideo(id: string): VideoRow {
  return {
    id,
    uri: `file:///mock/${id}.mp4`,
    filename: `${id}.mp4`,
    folder_id: 'f1',
    storage: 'gallery' as const,
    duration_ms: 60_000,
    width: 1080,
    height: 1920,
    file_created_at: 1_000,
    file_modified_at: null,
    added_to_library_at: 1_000,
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
  };
}

describe('FeedList queue-shrink scroll sync (V-04)', () => {
  let scrollToOffsetSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    scrollToOffsetSpy = jest.spyOn(FlatList.prototype as unknown as {
      scrollToOffset: (opts: { offset: number; animated?: boolean }) => void;
    }, 'scrollToOffset');
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(
        ['v1', 'v2'].map((id) => [id, makeVideo(id)]),
      ) as unknown as ReturnType<typeof useLibraryStore.getState>['videos'],
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
  });

  afterEach(() => {
    scrollToOffsetSpy.mockRestore();
  });

  async function renderFeed() {
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1', 'v2'] });
    expect(store.getState().queue).toEqual(['v1', 'v2']);
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <FeedList
          emptyMessage=""
          onBack={null}
          players={new Map()}
          registerPlayer={jest.fn()}
          refreshing={false}
          onRefresh={jest.fn()}
        />
      </FeedStoreContext.Provider>,
    );
    return { store, utils };
  }

  async function layout(utils: Awaited<ReturnType<typeof render>>) {
    const root = utils.getByTestId('feed-list-root');
    await act(async () => {
      root.props.onLayout({ nativeEvent: { layout: { width: 360, height: 640 } } });
    });
  }

  it('re-syncs the pager to the clamped activeIndex when the LAST item is removed', async () => {
    const { store, utils } = await renderFeed();
    await layout(utils);

    // Scroll to the second (last) video — it is the active one.
    await act(async () => {
      store.getState().setActiveIndex(1);
    });
    scrollToOffsetSpy.mockClear();

    // Delete it: the queue shrinks, activeIndex clamps to 0, and the
    // END_SENTINEL slides into offset 640 — without the sync the pager
    // stayed there showing EndOfFeedCard over playing audio.
    await act(async () => {
      store.getState().removeFromQueue('v2');
    });

    expect(store.getState().activeIndex).toBe(0);
    expect(scrollToOffsetSpy).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 0, animated: false }),
    );
    await utils.unmount();
  });

  it('keeps the SAME video on screen when an EARLIER item is removed mid-list', async () => {
    const { store, utils } = await renderFeed();
    await layout(utils);

    await act(async () => {
      store.getState().setActiveIndex(1);
    });
    scrollToOffsetSpy.mockClear();

    // Removing v1 (before the active v2) shifts v2 up to index 0 and the
    // effect scrolls to its NEW offset — same video, no sentinel flash.
    await act(async () => {
      store.getState().removeFromQueue('v1');
    });

    expect(store.getState().queue).toEqual(['v2']);
    expect(store.getState().activeIndex).toBe(0);
    expect(scrollToOffsetSpy).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 0, animated: false }),
    );
    await utils.unmount();
  });

  it('does NOT touch the scroll when the queue length is unchanged', async () => {
    const { store, utils } = await renderFeed();
    await layout(utils);

    scrollToOffsetSpy.mockClear();
    await act(async () => {
      store.getState().setActiveIndex(1); // no shrink, no re-sync
    });
    expect(scrollToOffsetSpy).not.toHaveBeenCalled();
    await utils.unmount();
  });
});

describe('FeedList and the touch lock (8.0.1, tested by tests)', () => {
  function scrollEnabledOf(utils: Awaited<ReturnType<typeof render>>): unknown[] {
    const found: unknown[] = [];
    const walk = (n: unknown): void => {
      if (!n || typeof n !== 'object') {
        return;
      }
      const node = n as { props?: Record<string, unknown>; children?: unknown[] };
      if (node.props && typeof node.props.scrollEnabled === 'boolean') {
        found.push(node.props.scrollEnabled);
      }
      (node.children ?? []).forEach(walk);
    };
    walk(utils.toJSON());
    return found;
  }

  it('the pager scroll is off while the touch lock is on, and back on after', async () => {
    const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(['v1', 'v2'].map((id) => [id, makeVideo(id)])) as never,
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1', 'v2'] });
    useUiStore.getState().setTouchLocked(false);
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <FeedList
          emptyMessage=""
          onBack={null}
          players={new Map()}
          registerPlayer={jest.fn()}
          refreshing={false}
          onRefresh={jest.fn()}
        />
      </FeedStoreContext.Provider>,
    );
    await act(async () => {
      utils.getByTestId('feed-list-root').props.onLayout({
        nativeEvent: { layout: { width: 360, height: 640 } },
      });
    });
    expect(scrollEnabledOf(utils)).toContain(true);
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(scrollEnabledOf(utils)).toEqual(expect.arrayContaining([false]));
    expect(scrollEnabledOf(utils)).not.toContain(true);
    await act(async () => {
      useUiStore.getState().setTouchLocked(false);
    });
    expect(scrollEnabledOf(utils)).toContain(true);
    await utils.unmount();
  });
});

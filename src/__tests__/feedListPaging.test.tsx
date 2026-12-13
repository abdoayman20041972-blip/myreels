import { render, act } from '@testing-library/react-native';
import { FlatList } from 'react-native';
import { FeedList } from '../features/feed/FeedList';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';
import { useSettingsStore } from '../state/settingsStore';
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

describe('FeedList paging: refocus snap and one page per fling (item 7)', () => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    spy = jest.spyOn(
      FlatList.prototype as unknown as {
        scrollToOffset: (opts: { offset: number; animated?: boolean }) => void;
      },
      'scrollToOffset',
    );
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(
        ['v1', 'v2', 'v3', 'v4', 'v5'].map((id) => [id, makeVideo(id)]),
      ) as unknown as ReturnType<typeof useLibraryStore.getState>['videos'],
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
  });
  afterEach(() => spy.mockRestore());

  async function setup(players: Map<number, any> = new Map()) {
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1', 'v2', 'v3', 'v4', 'v5'] });
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <FeedList
          emptyMessage=""
          onBack={null}
          players={players}
          registerPlayer={jest.fn()}
          refreshing={false}
          onRefresh={jest.fn()}
        />
      </FeedStoreContext.Provider>,
    );
    const root = utils.getByTestId('feed-list-root');
    await act(async () => {
      root.props.onLayout({ nativeEvent: { layout: { width: 360, height: 640 } } });
    });
    const list = utils.root!.queryAll((n) => typeof n.props?.onMomentumScrollEnd === 'function')[0];
    return { store, utils, list };
  }

  const ev = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } });

  it('uses interval momentum off so a fling cannot skip pages', async () => {
    const { list, utils } = await setup();
    expect(list.props.disableIntervalMomentum).toBe(true);
    await utils.unmount();
  });

  it('a fling that lands 3 pages away is pulled back to one page', async () => {
    const { store, list, utils } = await setup();
    spy.mockClear();
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onMomentumScrollEnd(ev(640 * 3));
    });
    expect(store.getState().activeIndex).toBe(1);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ offset: 640 }));
    await utils.unmount();
  });

  it('a normal one-page swipe is left alone', async () => {
    const { store, list, utils } = await setup();
    spy.mockClear();
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onMomentumScrollEnd(ev(640));
    });
    expect(store.getState().activeIndex).toBe(1);
    expect(spy).not.toHaveBeenCalled();
    await utils.unmount();
  });

  it('a fling from the last video can reach the end card', async () => {
    const { store, list, utils } = await setup();
    await act(async () => {
      store.getState().setActiveIndex(4);
    });
    spy.mockClear();
    await act(async () => {
      list.props.onScrollBeginDrag(ev(640 * 4));
      list.props.onMomentumScrollEnd(ev(640 * 5));
    });
    // The end sentinel sits at index 5: it is not clamped back.
    expect(spy).not.toHaveBeenCalled();
    expect(store.getState().activeIndex).toBe(4);
    await utils.unmount();
  });

  it('a programmatic scroll (no drag) is never clamped', async () => {
    const { store, list, utils } = await setup();
    await act(async () => {
      list.props.onMomentumScrollEnd(ev(640 * 3));
    });
    expect(store.getState().activeIndex).toBe(3);
    await utils.unmount();
  });

  it('refocusing the tab snaps the pager to the active page', async () => {
    const { store, utils } = await setup();
    await act(async () => {
      store.getState().setActiveIndex(2);
      store.getState().setScreenFocused(false);
    });
    spy.mockClear();
    await act(async () => {
      store.getState().setScreenFocused(true);
    });
    expect(spy).toHaveBeenCalledWith({ offset: 640 * 2, animated: false });
    await utils.unmount();
  });
});

describe('8.0.0 phase 1: swipe audio overlap', () => {
  beforeEach(() => {
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(
        ['v1', 'v2', 'v3'].map((id) => [id, makeVideo(id)]),
      ) as unknown as ReturnType<typeof useLibraryStore.getState>['videos'],
      folders: new Map(),
    } as never);
  });
  const ev = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } });
  // A full scroll event: the list's own onScroll reads layout and content size.
  const sc = (y: number) => ({
    nativeEvent: {
      contentOffset: { x: 0, y },
      layoutMeasurement: { width: 360, height: 640 },
      contentSize: { width: 360, height: 640 * 4 },
      velocity: { x: 0, y: 0 },
    },
  });
  async function setup2(players: Map<number, any>) {
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1', 'v2', 'v3'] });
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <FeedList emptyMessage="" onBack={null} players={players} registerPlayer={jest.fn()} refreshing={false} onRefresh={jest.fn()} />
      </FeedStoreContext.Provider>,
    );
    await act(async () => {
      utils.getByTestId('feed-list-root').props.onLayout({ nativeEvent: { layout: { width: 360, height: 640 } } });
    });
    const list = utils.root!.queryAll((n) => typeof n.props?.onMomentumScrollEnd === 'function')[0];
    return { utils, list };
  }

  it('8.1.3: touching and a small drag do not touch the sound', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
    });
    expect(p0.muted).toBe(false);
    await act(async () => {
      list.props.onScroll(sc(60)); // ~9% of a 640 page
      list.props.onScroll(sc(120)); // ~19%, still under the commit line
    });
    expect(p0.muted).toBe(false);
    await utils.unmount();
  });

  it('8.1.3: a small downward drag released back on the same video never mutes it', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const writes: boolean[] = [];
    const p0 = {
      _m: false,
      get muted() {
        return this._m;
      },
      set muted(v: boolean) {
        writes.push(v);
        this._m = v;
      },
    };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(90));
      list.props.onScrollEndDrag(ev(90));
      list.props.onMomentumScrollBegin();
      list.props.onScroll(sc(40));
      list.props.onMomentumScrollEnd(ev(0));
    });
    expect(writes).not.toContain(true);
    expect(p0.muted).toBe(false);
    await utils.unmount();
  });

  it('8.1.3: a small upward drag (from page 1) never mutes it either', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p1 = { muted: false };
    const { list, utils } = await setup2(new Map([[1, p1]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(640));
      list.props.onScroll(sc(560));
      list.props.onScrollEndDrag(ev(560));
      list.props.onMomentumScrollBegin();
      list.props.onMomentumScrollEnd(ev(640));
    });
    expect(p1.muted).toBe(false);
    await utils.unmount();
  });

  it('8.1.3: a real swipe mutes the outgoing video once it passes the commit line, before the page settles', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(100));
    });
    expect(p0.muted).toBe(false);
    await act(async () => {
      list.props.onScroll(sc(170)); // 26.5% of the page
    });
    expect(p0.muted).toBe(true);
    await utils.unmount();
  });

  it('8.1.3: a flick (short drag, the distance is covered by momentum) mutes during momentum', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const p1 = { muted: true };
    const { list, utils } = await setup2(new Map([[0, p0], [1, p1]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(30));
      list.props.onScrollEndDrag(ev(30));
      list.props.onMomentumScrollBegin();
    });
    expect(p0.muted).toBe(false);
    await act(async () => {
      list.props.onScroll(sc(200));
    });
    expect(p0.muted).toBe(true);
    await act(async () => {
      list.props.onScroll(sc(640));
      list.props.onMomentumScrollEnd(ev(640));
    });
    expect(p0.muted).toBe(true);
    expect(p1.muted).toBe(false);
    await utils.unmount();
  });

  it('8.1.3: dragging past the commit line and back near the start (finger still down) gives the sound back', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(250));
    });
    expect(p0.muted).toBe(true);
    await act(async () => {
      list.props.onScroll(sc(150)); // between the lines: stays as it is
    });
    expect(p0.muted).toBe(true);
    await act(async () => {
      list.props.onScroll(sc(40)); // under 10%
    });
    expect(p0.muted).toBe(false);
    await act(async () => {
      list.props.onScroll(sc(300)); // goes again: committed again
    });
    expect(p0.muted).toBe(true);
    await utils.unmount();
  });

  it('8.1.3: a scroll with no drag (auto-scroll, programmatic) never mutes through the swipe path', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScroll(sc(300));
    });
    expect(p0.muted).toBe(false);
    await utils.unmount();
  });

  it('undoes the mute when the drag settles back on the same page', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(300));
      list.props.onScrollEndDrag(ev(0));
    });
    expect(p0.muted).toBe(false);
    await utils.unmount();
  });

  it('keeps the outgoing video muted after a page change; the new one follows the setting', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const p1 = { muted: true };
    const { list, utils } = await setup2(new Map([[0, p0], [1, p1]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(300));
      list.props.onScrollEndDrag(ev(300));
      list.props.onMomentumScrollEnd(ev(640));
    });
    expect(p0.muted).toBe(true);
    expect(p1.muted).toBe(false);
    await utils.unmount();
  });

  it('stuck-mute guard: an unaligned release with no momentum restores after a short wait', async () => {
    jest.useFakeTimers();
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(200));
      list.props.onScrollEndDrag(ev(200));
    });
    expect(p0.muted).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(p0.muted).toBe(false);
    await utils.unmount();
    jest.useRealTimers();
  });

  it('pull-to-refresh at the top (negative offset, no momentum) is not left muted', async () => {
    jest.useFakeTimers();
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(-200)); // a long pull past the commit line
      expect(p0.muted).toBe(false); // overscroll never counts as a swipe
      list.props.onScrollEndDrag(ev(-70));
      jest.advanceTimersByTime(500);
    });
    expect(p0.muted).toBe(false);
    await utils.unmount();
    jest.useRealTimers();
  });

  it('momentum that starts after the release cancels the guard; momentum end restores', async () => {
    jest.useFakeTimers();
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const p1 = { muted: true };
    const { list, utils } = await setup2(new Map([[0, p0], [1, p1]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(200));
      list.props.onScrollEndDrag(ev(200));
      list.props.onMomentumScrollBegin();
      jest.advanceTimersByTime(2000);
    });
    expect(p0.muted).toBe(true); // still scrolling: the outgoing video stays silent
    await act(async () => {
      list.props.onMomentumScrollEnd(ev(640));
    });
    expect(p1.muted).toBe(false);
    await utils.unmount();
    jest.useRealTimers();
  });

  it('a new drag during momentum keeps the outgoing video muted and then restores correctly', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(300));
      list.props.onMomentumScrollBegin();
      list.props.onScrollBeginDrag(ev(300));
      list.props.onMomentumScrollEnd(ev(0));
    });
    expect(p0.muted).toBe(false);
    await utils.unmount();
  });

  it('unmounting mid-drag restores the mute', async () => {
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(300));
    });
    expect(p0.muted).toBe(true);
    await utils.unmount();
    expect(p0.muted).toBe(false);
  });

  it('E1: a released player (muted setter throws) never makes the restore throw', async () => {
    jest.useFakeTimers();
    useSettingsStore.setState({ muted: false } as never);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let released = false;
    const p0 = {
      _m: false,
      get muted() {
        return this._m;
      },
      set muted(v: boolean) {
        if (released) {
          throw new Error('released');
        }
        this._m = v;
      },
    };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(200));
      list.props.onScrollEndDrag(ev(200));
    });
    released = true;
    await act(async () => {
      jest.advanceTimersByTime(500);
      list.props.onMomentumScrollEnd(ev(0));
    });
    expect(warn).toHaveBeenCalled();
    await utils.unmount();
    warn.mockRestore();
    jest.useRealTimers();
  });

  it('E1: a player no longer in the registry is not written to', async () => {
    jest.useFakeTimers();
    useSettingsStore.setState({ muted: false } as never);
    const p0 = { muted: false };
    const players = new Map<number, any>([[0, p0]]);
    const { list, utils } = await setup2(players);
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(200));
      list.props.onScrollEndDrag(ev(200));
    });
    expect(p0.muted).toBe(true);
    players.delete(0); // recycled away
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(p0.muted).toBe(true); // untouched
    await utils.unmount();
    jest.useRealTimers();
  });

  it('a user who muted globally stays muted after the swipe', async () => {
    useSettingsStore.setState({ muted: true } as never);
    const p0 = { muted: true };
    const { list, utils } = await setup2(new Map([[0, p0]]));
    await act(async () => {
      list.props.onScrollBeginDrag(ev(0));
      list.props.onScroll(sc(300));
      list.props.onMomentumScrollEnd(ev(0));
    });
    expect(p0.muted).toBe(true);
    await utils.unmount();
  });
});

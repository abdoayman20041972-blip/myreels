import { render, act } from '@testing-library/react-native';
import { VideoItem } from '../features/feed/VideoItem';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';
import { useLibraryStore } from '../state/libraryStore';
import { useSettingsStore } from '../state/settingsStore';
import { useUiStore } from '../state/uiStore';
import { appAlert, resetDialogsForTest } from '../ui/appDialog';
import type { VideoRow } from '../data/types';
import type { VideoPlayer } from 'expo-video';

/**
 * v3.5 regression — the v3.4 Android crash:
 * "Error: Invalid hook call. Hooks can only be called inside of the body of
 * a function component … at useFeedStoreInstance … commitHookEffectListMount".
 *
 * VideoItem's deactivation effect called useFeedStoreInstance() INSIDE
 * useEffect. useContext-in-an-effect throws the moment a NON-ACTIVE item
 * mounts (the FlatList mounts the next item paused) — i.e. the feed crashed
 * right at open. tsc/lint could not see it; only RENDERING the component
 * executes the effect, so this test renders a real VideoItem the way
 * FeedList does: below a real FeedStoreContext.Provider, inactive.
 *
 * The fix: consume the store ONCE in the component body (`feedStore`) and
 * read it imperatively inside the effect.
 */

type Listener = (event: unknown) => void;

/** v6.10.x — a CAPTURING fake player: the V-03/V-08 tests must drive the
 * same statusChange/timeUpdate listeners the real player wires. */
class FakeVideoPlayer {
  listeners = new Map<string, Listener[]>();
  loop = false;
  muted = false;
  preservesPitch = true;
  timeUpdateEventInterval = 0;
  playbackRate = 1;
  currentTime = 0;
  duration = 60;
  playing = false;
  videoTrack: unknown = null;
  play = jest.fn(async () => {});
  pause = jest.fn();
  release = jest.fn();
  addListener(event: string, cb: Listener): { remove: () => void } {
    const arr = this.listeners.get(event) ?? [];
    arr.push(cb);
    this.listeners.set(event, arr);
    return {
      remove: () => {
        const a = this.listeners.get(event) ?? [];
        const i = a.indexOf(cb);
        if (i >= 0) {
          a.splice(i, 1);
        }
      },
    };
  }
  removeListener = jest.fn();
  emit(event: string, payload: unknown): void {
    for (const cb of [...(this.listeners.get(event) ?? [])]) {
      cb(payload);
    }
  }
  asPlayer(): VideoPlayer {
    return this as unknown as VideoPlayer;
  }
}

let mockPlayer: FakeVideoPlayer;
/** v6.10.x (V-03) — the props VideoItem hands to ZoomableVideo. */
let zoomableProps: Record<string, unknown> | null = null;

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
}));

jest.mock('expo-video', () => ({
  useVideoPlayer: (_source: unknown, setup: (p: unknown) => void) => {
    if (setup) {
      setup(mockPlayer);
    }
    return mockPlayer;
  },
  isPictureInPictureSupported: () => false,
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => {}),
  deactivateKeepAwake: jest.fn(),
}));

jest.mock('../features/feed/ZoomableVideo', () => ({
  ZoomableVideo: (props: Record<string, unknown>) => {
    zoomableProps = props;
    return null;
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../features/feed/TopBar', () => ({ TopBar: () => null }));
jest.mock('../features/feed/SideActions', () => ({ SideActions: () => null }));
jest.mock('../features/feed/VideoInfo', () => ({ VideoInfo: () => null }));
jest.mock('../features/feed/ProgressBar', () => ({ ProgressBar: () => null }));
jest.mock('../features/feed/ErrorCard', () => ({ ErrorCard: () => null }));
jest.mock('../features/feed/useWatchTracker', () => ({ useWatchTracker: () => {} }));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
// v6.10.x (V-10) — text markers so the tests can see which scrims render.
jest.mock('../ui/Scrim', () => {
  const RN = jest.requireActual('react-native');
  return {
    BottomScrim: () => <RN.Text>bottom-scrim-marker</RN.Text>,
    TopScrim: () => <RN.Text>top-scrim-marker</RN.Text>,
  };
});
jest.mock('../ui/haptics', () => ({
  hapticLight: jest.fn(),
  hapticSelect: jest.fn(),
  hapticSuccess: jest.fn(),
}));
jest.mock('../services/share', () => ({
  shareVideoFile: jest.fn(async () => 'ok'),
}));

function makeVideo(id: string, overrides: Partial<VideoRow> = {}): VideoRow {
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
    ...overrides,
  };
}

function setLibraryVideos(videos: VideoRow[]): void {
  useLibraryStore.setState({
    hydrated: true,
    videos: new Map(videos.map((v) => [v.id, v])),
    folders: new Map(),
    commentCounts: {},
    lastSyncAt: null,
    syncing: false,
    syncProgress: null,
  });
}

beforeEach(() => {
  mockPlayer = new FakeVideoPlayer();
  zoomableProps = null;
  useSettingsStore.setState({
    hydrated: true,
    muted: false,
    pipEnabled: true,
    autoScrollEnabled: false,
    showFolderChip: true,
    showFilename: true,
    defaultSpeed: 1,
  } as Partial<ReturnType<typeof useSettingsStore.getState>>);
});

async function renderInactiveItem(index = 1) {
  // A real per-screen store, frozen as a stuck gesture would leave it.
  const store = createFeedStore();
  store.getState().setScrollEnabled(false);
  const utils = await render(
    <FeedStoreContext.Provider value={store}>
      <VideoItem
        videoId="v1"
        isActive={false}
        itemHeight={640}
        sourceLabel={null}
        onSkip={() => {}}
        registerPlayer={() => {}}
        index={index}
      />
    </FeedStoreContext.Provider>,
  );
  return { store, utils };
}

describe('VideoItem deactivation effect (v3.4 Invalid-hook-call regression)', () => {
  it('mounts an INACTIVE item under the provider without throwing', async () => {
    setLibraryVideos([makeVideo('v1')]);
    // Before the fix this render threw:
    //   "Invalid hook call … at useFeedStoreInstance"
    // because the effect body called the context hook.
    const { utils } = await renderInactiveItem();
    await utils.unmount();
  });

  it('unfreezes a stuck scroll when the item leaves the active slot', async () => {
    setLibraryVideos([makeVideo('v1')]);
    const { store, utils } = await renderInactiveItem();
    // The effect (now reading the BODY-level store instance) ran on mount
    // and restored scrolling — the exact behavior v3.4 wanted.
    expect(store.getState().scrollEnabled).toBe(true);
    await utils.unmount();
  });

  it('renders the ACTIVE item without touching the freeze state', async () => {
    setLibraryVideos([makeVideo('v1')]);
    const store = createFeedStore();
    store.getState().setScrollEnabled(false);
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive
          itemHeight={640}
          sourceLabel="مجلد"
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    // Active items never run the deactivation branch.
    expect(store.getState().scrollEnabled).toBe(false);
    await utils.unmount();
  });
});

describe('VideoItem PiP gating (V-03 — screenFocused guard)', () => {
  it('arms allowsPiP only while the screen is focused, even for the active item', async () => {
    setLibraryVideos([makeVideo('v1')]);
    const store = createFeedStore();
    store.getState().setScreenFocused(true);
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive
          itemHeight={640}
          sourceLabel={null}
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    // Focused + active + enabled + unlocked -> armed.
    expect(zoomableProps?.allowsPiP).toBe(true);

    // The home-tab feed stays MOUNTED behind Folders/Settings: the store's
    // screenFocused flips false, and PiP must disarm even though isActive
    // is still true (the Android 12+ auto-enter bug the report describes).
    await act(async () => {
      store.getState().setScreenFocused(false);
    });
    expect(zoomableProps?.allowsPiP).toBe(false);

    await act(async () => {
      store.getState().setScreenFocused(true);
    });
    expect(zoomableProps?.allowsPiP).toBe(true);
    await utils.unmount();
  });

  it('never arms PiP for an inactive item, focused screen or not', async () => {
    setLibraryVideos([makeVideo('v1')]);
    const store = createFeedStore();
    store.getState().setScreenFocused(true);
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive={false}
          itemHeight={640}
          sourceLabel={null}
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    expect(zoomableProps?.allowsPiP).toBe(false);
    await utils.unmount();
  });
});

describe('VideoItem auto-advance gating (V-08 — recycled-cell stale ticks)', () => {
  it('ignores an end-of-playback timeUpdate that lands BEFORE readyToPlay of the new source', async () => {
    setLibraryVideos([makeVideo('v1')]);
    useSettingsStore.setState({ autoScrollEnabled: true });
    const store = createFeedStore();
    const onSkip = jest.fn();
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive
          itemHeight={640}
          sourceLabel={null}
          onSkip={onSkip}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );

    // The recycled-cell race: the OLD source's final tick (within the
    // advance tolerance of the duration) arrives before the NEW source
    // fires readyToPlay. The skip must NOT fire.
    await act(async () => {
      mockPlayer.emit('timeUpdate', { currentTime: 59.6 }); // >= 60 - 0.55
    });
    expect(onSkip).not.toHaveBeenCalled();

    // Once the new source is actually ready, the same tick advances once.
    await act(async () => {
      mockPlayer.emit('statusChange', { status: 'readyToPlay' });
    });
    await act(async () => {
      mockPlayer.emit('timeUpdate', { currentTime: 59.6 });
    });
    expect(onSkip).toHaveBeenCalledTimes(1);
    await utils.unmount();
  });
});

describe('VideoItem auto-advance scroll-back loop', () => {
  it('a video parked at its end is rewound when revisited and does not skip again until it plays to the end again', async () => {
    setLibraryVideos([makeVideo('v1')]);
    useSettingsStore.setState({ autoScrollEnabled: true });
    const store = createFeedStore();
    const onSkip = jest.fn();
    const el = (active: boolean) => (
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive={active}
          itemHeight={640}
          sourceLabel={null}
          onSkip={onSkip}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>
    );
    const utils = await render(el(true));
    await act(async () => {
      mockPlayer.emit('statusChange', { status: 'readyToPlay' });
    });
    await act(async () => {
      mockPlayer.emit('timeUpdate', { currentTime: 59.8 });
    });
    expect(onSkip).toHaveBeenCalledTimes(1);

    // Feed moved on, the user scrolls back UP: the player is still parked at the end.
    mockPlayer.currentTime = 59.9;
    await utils.rerender(el(false));
    await utils.rerender(el(true));
    expect(mockPlayer.currentTime).toBe(0);
    await act(async () => {
      mockPlayer.emit('timeUpdate', { currentTime: 59.9 }); // stale end tick
    });
    expect(onSkip).toHaveBeenCalledTimes(1);

    // It replays; reaching the end again advances once more.
    await act(async () => {
      mockPlayer.emit('timeUpdate', { currentTime: 5 });
    });
    await act(async () => {
      mockPlayer.emit('timeUpdate', { currentTime: 59.8 });
    });
    expect(onSkip).toHaveBeenCalledTimes(2);
    await utils.unmount();
  });
});

describe('VideoItem scrim gating (V-10 — no bare gradient)', () => {
  it('hides the bottom scrim when every info element is disabled', async () => {
    setLibraryVideos([makeVideo('v1')]);
    useSettingsStore.setState({ showFolderChip: false, showFilename: false });
    const store = createFeedStore();
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive={false}
          itemHeight={640}
          sourceLabel={null}
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    expect(utils.queryByText('bottom-scrim-marker')).toBeNull();
    await utils.unmount();
  });

  it('keeps the bottom scrim (and the app-only badge) for a private video with both toggles off', async () => {
    setLibraryVideos([
      makeVideo('v1', { storage: 'private' as const, is_private: 1, is_hidden: 0 }),
    ]);
    useSettingsStore.setState({ showFolderChip: false, showFilename: false });
    const store = createFeedStore();
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive={false}
          itemHeight={640}
          sourceLabel={null}
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    // The privacy badge keeps the info block (and its scrim) alive.
    expect(utils.queryByText('bottom-scrim-marker')).not.toBeNull();
    await utils.unmount();
  });

  it('shows the bottom scrim when the filename is on', async () => {
    setLibraryVideos([makeVideo('v1')]);
    useSettingsStore.setState({ showFolderChip: false, showFilename: true });
    const store = createFeedStore();
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive={false}
          itemHeight={640}
          sourceLabel={null}
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    expect(utils.queryByText('bottom-scrim-marker')).not.toBeNull();
    await utils.unmount();
  });
});

describe('8.0.0 phase 1: auto-advance with a sheet or dialog open (B1/B2)', () => {
  async function mountActive(onSkip: () => void) {
    setLibraryVideos([makeVideo('v1')]);
    useSettingsStore.setState({ autoScrollEnabled: true });
    const store = createFeedStore();
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive
          itemHeight={640}
          sourceLabel={null}
          onSkip={onSkip}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    await act(async () => {
      mockPlayer.emit('statusChange', { status: 'readyToPlay' });
    });
    return utils;
  }

  afterEach(() => {
    useUiStore.getState().closeSheet();
    resetDialogsForTest();
  });

  it.each(['more', 'comments', 'speed'] as const)(
    'does not skip at the end while the %s sheet is open, nor after it closes',
    async (sheet) => {
      const onSkip = jest.fn();
      const utils = await mountActive(onSkip);
      await act(async () => {
        useUiStore.getState().openSheet(sheet, 'v1');
      });
      await act(async () => {
        mockPlayer.emit('timeUpdate', { currentTime: 59.8 });
      });
      expect(onSkip).not.toHaveBeenCalled();
      await act(async () => {
        useUiStore.getState().closeSheet();
      });
      // A stray tick after closing must not skip either (latch stays closed).
      await act(async () => {
        mockPlayer.emit('timeUpdate', { currentTime: 59.9 });
      });
      expect(onSkip).not.toHaveBeenCalled();
      // A replay re-arms it: the next real end advances once.
      await act(async () => {
        mockPlayer.emit('timeUpdate', { currentTime: 3 });
      });
      await act(async () => {
        mockPlayer.emit('timeUpdate', { currentTime: 59.8 });
      });
      expect(onSkip).toHaveBeenCalledTimes(1);
      await utils.unmount();
    },
  );

  it('does not skip while an in-app dialog is showing', async () => {
    const onSkip = jest.fn();
    const utils = await mountActive(onSkip);
    appAlert('t', 'm');
    await act(async () => {
      mockPlayer.emit('timeUpdate', { currentTime: 59.8 });
    });
    expect(onSkip).not.toHaveBeenCalled();
    await utils.unmount();
  });

  it('A1: the mute follows the setting whenever an item becomes active, by any route', async () => {
    setLibraryVideos([makeVideo('v1')]);
    useSettingsStore.setState({ muted: false });
    const store = createFeedStore();
    const el = (active: boolean) => (
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive={active}
          itemHeight={640}
          sourceLabel={null}
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>
    );
    const utils = await render(el(false));
    mockPlayer.muted = true; // left muted by a swipe that never restored it
    await utils.rerender(el(true));
    expect(mockPlayer.muted).toBe(false);
    // and a globally muted user stays muted
    useSettingsStore.setState({ muted: true });
    await utils.rerender(el(false));
    mockPlayer.muted = false;
    await utils.rerender(el(true));
    expect(mockPlayer.muted).toBe(true);
    await utils.unmount();
  });

  it('E3: a feed refocus re-applies the mute setting to the active item', async () => {
    setLibraryVideos([makeVideo('v1')]);
    useSettingsStore.setState({ muted: false });
    const store = createFeedStore();
    const utils = await render(
      <FeedStoreContext.Provider value={store}>
        <VideoItem
          videoId="v1"
          isActive
          itemHeight={640}
          sourceLabel={null}
          onSkip={() => {}}
          registerPlayer={() => {}}
          index={0}
        />
      </FeedStoreContext.Provider>,
    );
    await act(async () => {
      store.getState().setScreenFocused(false);
    });
    mockPlayer.muted = true; // left over from a swipe
    await act(async () => {
      store.getState().setScreenFocused(true);
    });
    expect(mockPlayer.muted).toBe(false);
    await utils.unmount();
  });
});

import { render } from '@testing-library/react-native';
import { VideoItem } from '../features/feed/VideoItem';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';
import { useLibraryStore } from '../state/libraryStore';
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

function mockFakePlayer(): VideoPlayer {
  return {
    loop: false,
    muted: false,
    preservesPitch: true,
    timeUpdateEventInterval: 0,
    playbackRate: 1,
    currentTime: 0,
    duration: 60,
    playing: false,
    videoTrack: null,
    play: jest.fn(),
    pause: jest.fn(),
    release: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    removeListener: jest.fn(),
  } as unknown as VideoPlayer;
}

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
  getDb: jest.fn(async () => ({ __fake: true })),
  resetDatabaseSingleton: jest.fn(),
}));

jest.mock('expo-video', () => ({
  useVideoPlayer: (_source: unknown, _setup: unknown) => mockFakePlayer(),
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => {}),
  deactivateKeepAwake: jest.fn(),
}));

jest.mock('../features/feed/ZoomableVideo', () => ({ ZoomableVideo: () => null }));
jest.mock('../features/feed/TopBar', () => ({ TopBar: () => null }));
jest.mock('../features/feed/SideActions', () => ({ SideActions: () => null }));
jest.mock('../features/feed/VideoInfo', () => ({ VideoInfo: () => null }));
jest.mock('../features/feed/ProgressBar', () => ({ ProgressBar: () => null }));
jest.mock('../features/feed/ErrorCard', () => ({ ErrorCard: () => null }));
jest.mock('../features/feed/useWatchTracker', () => ({ useWatchTracker: () => {} }));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/Scrim', () => ({ BottomScrim: () => null }));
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

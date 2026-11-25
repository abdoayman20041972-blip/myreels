import { render } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import { FeedScreen } from '../features/feed/FeedScreen';
import { useFeedStore } from '../state/feedStore';
import { useLibraryStore } from '../state/libraryStore';
import type { VideoRow } from '../data/types';

/**
 * Regression tests for the per-screen feed store wiring (finding F17).
 *
 * Backstory: the F2 fix (commit 2b22df5) made FeedScreen create a per-instance
 * store AND render FeedStoreContext.Provider itself — while also calling
 * useFeedStore in its own body. A provider rendered by a component applies
 * only to that component's children, never to the component itself, so the
 * home tab crashed AT STARTUP (every build from 2b22df5 to f49f5e8) with:
 *   "Error: FeedStoreContext is missing — render FeedScreen first."
 * (proven on device via the f49f5e8 ErrorBoundary capture). tsc / lint /
 * Jest all passed because nothing actually rendered the screen.
 *
 * These tests render the REAL FeedScreen (heavy children mocked) so the
 * provider/consumer wiring is executed, and they keep the per-instance
 * isolation (F2) under test too.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  useFocusEffect: (_effect: unknown) => {},
}));

// v2.1: FeedScreen no longer uses expo-navigation-bar (the immersive nav-bar
// hiding that made the tab bar jump was removed) — no mock needed.

// jest.mock factories may only reference identifiers starting with "mock";
// that forces a lowercase name here, which react-hooks/rules-of-hooks then
// flags because it cannot see this is a component. The disables below are
// deliberate — the hooks run inside a real component at render time.
function mockFeedListComponent(): React.JSX.Element {
  // Consumes the REAL feed-store context exactly like production FeedList:
  // this throws "FeedStoreContext is missing" if no provider is above it.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const scope = useFeedStore((s) => s.scope);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const queueLength = useFeedStore((s) => s.queue.length);
  return <Text>{`mock-feed:${scope ?? 'none'}:${queueLength}`}</Text>;
}

jest.mock('../features/feed/FeedList', () => ({ FeedList: mockFeedListComponent }));
jest.mock('../features/feed/TouchLock', () => ({ TouchLock: () => null }));
jest.mock('../features/feed/SpeedSheet', () => ({ SpeedSheet: () => null }));
jest.mock('../features/feed/CommentsSheet', () => ({ CommentsSheet: () => null }));
jest.mock('../features/feed/MoreSheet', () => ({ MoreSheet: () => null }));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));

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

describe('FeedScreen per-screen store wiring (F11 regression)', () => {
  it('renders without crashing and provides the opened queue to the subtree', async () => {
    setLibraryVideos([makeVideo('v1'), makeVideo('v2', { liked: 1 })]);

    const screen = await render(<FeedScreen scope="general" />);

    // Before the fix this render threw "FeedStoreContext is missing".
    // The mocked FeedList consumes useFeedStore BELOW the provider and sees
    // the queue opened by the mount effect (general = all non-missing videos).
    expect(screen.getByText('mock-feed:general:2')).toBeTruthy();
    await screen.unmount();
  });

  it('gives every FeedScreen instance its own store (home tab + scoped feed)', async () => {
    setLibraryVideos([makeVideo('v1'), makeVideo('v2', { liked: 1 })]);

    // The home tab stays mounted while /feed/liked is pushed on top of it —
    // both instances must keep independent queues (original F2 defect).
    const screen = await render(
      <View>
        <FeedScreen scope="general" />
        <FeedScreen scope="liked" />
      </View>,
    );

    expect(screen.getByText('mock-feed:general:2')).toBeTruthy();
    expect(screen.getByText('mock-feed:liked:1')).toBeTruthy();
    await screen.unmount();
  });

  it('shows the loading view before hydration without rendering the feed', async () => {
    useLibraryStore.setState({ hydrated: false });

    const screen = await render(<FeedScreen scope="general" />);

    // No crash while the library hydrates, and no context consumer rendered.
    expect(screen.queryByText(/mock-feed:/)).toBeNull();
    await screen.unmount();
  });

  it('v6.5.1 two-phase boot: the queue opens only AFTER the library hydrates', async () => {
    // Phase A done, Phase B pending: the feed mounts with an empty library.
    useLibraryStore.setState({
      hydrated: false,
      videos: new Map(),
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });

    const screen = await render(<FeedScreen scope="general" />);
    // Loading view — and crucially openFeed has NOT frozen an empty queue.
    expect(screen.queryByText(/mock-feed:/)).toBeNull();

    // Phase B lands: the library hydrates under the already-mounted feed.
    setLibraryVideos([makeVideo('v1'), makeVideo('v2'), makeVideo('v3')]);

    // The hydrate-gated mount effect re-ran and opened the REAL queue.
    expect(await screen.findByText('mock-feed:general:3')).toBeTruthy();
    await screen.unmount();
  });
});

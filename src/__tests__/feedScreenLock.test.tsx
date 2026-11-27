import { BackHandler } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedScreen } from '../features/feed/FeedScreen';
import { SideActions } from '../features/feed/SideActions';
import { useLibraryStore } from '../state/libraryStore';
import { useLockStore } from '../state/lockStore';
import { useUiStore } from '../state/uiStore';
import { strings } from '../ui/strings.ar';

/**
 * 8.0.1 review H1/M1: with the touch lock on, the hide button stays live, and
 * hiding everything can never strand the user: the lock button and the
 * restore button are still there, and the back key stays blocked.
 */

jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({ __fake: true })) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  useFocusEffect: (_effect: unknown) => {},
}));
// The feed item wiring, reduced to what matters: the real SideActions reading
// the real store, exactly like VideoItem passes `locked` and onCleanMode.
function mockFeedListComponent(): React.JSX.Element {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const locked = useUiStore((s) => s.touchLocked);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const clean = useUiStore((s) => s.cleanMode);
  return clean ? (
    <></>
  ) : (
    <SideActions
      locked={locked}
      liked={false}
      commentCount={0}
      bottomOffset={100}
      onLike={() => {}}
      onComments={() => {}}
      onShare={() => {}}
      onCleanMode={() => useUiStore.getState().toggleCleanMode()}
      speed={1}
      onSpeed={() => {}}
      onMore={() => {}}
      onFullscreen={null}
    />
  );
}
jest.mock('../features/feed/FeedList', () => ({ FeedList: mockFeedListComponent }));
jest.mock('../features/feed/SpeedSheet', () => ({ SpeedSheet: () => null }));
jest.mock('../features/feed/CommentsSheet', () => ({ CommentsSheet: () => null }));
jest.mock('../features/feed/MoreSheet', () => ({ MoreSheet: () => null }));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/haptics', () => ({ hapticLight: jest.fn(), hapticSelect: jest.fn() }));

const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 360, height: 800 },
      insets: { top: 24, bottom: 0, left: 0, right: 0 },
    }}
  >
    {node}
  </SafeAreaProvider>
);

describe('touch lock + hide (H1, tested by tests)', () => {
  beforeEach(() => {
    useUiStore.getState().setCleanMode(false);
    useUiStore.getState().setTouchLocked(false);
    useLockStore.getState().setLocked(false);
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(),
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
  });

  it('lock, hide everything: the lock button and the restore button remain, unlock works', async () => {
    const screen = await render(wrap(<FeedScreen scope="general" />));
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    await fireEvent.press(screen.getByLabelText(strings.a11yCleanModeButton));
    expect(useUiStore.getState().cleanMode).toBe(true);
    // nothing but the two escape hatches
    expect(screen.queryByLabelText(strings.a11yCleanModeButton)).toBeNull();
    expect(screen.getByLabelText(strings.a11yExitCleanModeButton)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(strings.a11yTouchUnlock));
    expect(useUiStore.getState().touchLocked).toBe(false);
    await fireEvent.press(screen.getByLabelText(strings.a11yExitCleanModeButton));
    expect(useUiStore.getState().cleanMode).toBe(false);
    await screen.unmount();
  });

  it('the back key is swallowed while locked and released after unlock', async () => {
    const handlers: (() => boolean)[] = [];
    const remove = jest.fn();
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((
      _e: string,
      fn: () => boolean,
    ) => {
      handlers.push(fn);
      return { remove };
    }) as never);
    const screen = await render(wrap(<FeedScreen scope="general" />));
    const before = handlers.length;
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(handlers.length).toBeGreaterThan(before);
    expect(handlers[handlers.length - 1]()).toBe(true);
    const removed = remove.mock.calls.length;
    await act(async () => {
      useUiStore.getState().setTouchLocked(false);
    });
    expect(remove.mock.calls.length).toBeGreaterThan(removed);
    spy.mockRestore();
    await screen.unmount();
  });

  it('M1: the app lock coming up ends the touch lock', async () => {
    const screen = await render(wrap(<FeedScreen scope="general" />));
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(useUiStore.getState().touchLocked).toBe(true);
    await act(async () => {
      useLockStore.getState().setLocked(true);
    });
    expect(useUiStore.getState().touchLocked).toBe(false);
    await screen.unmount();
  });
});

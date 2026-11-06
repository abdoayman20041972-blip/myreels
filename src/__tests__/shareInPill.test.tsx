import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { AppState, BackHandler } from 'react-native';
import ShareInRoute from '../app/share-in';
import { useShareInStore } from '../state/shareInStore';
import { useDownloadQueueStore } from '../state/downloadQueueStore';
import { useLockStore } from '../state/lockStore';

/**
 * v5.4 — the share-in page (opaque; fed by the native ShareReceiverActivity
 * card's go=1 handoff). What must hold:
 *  - the page renders the download button for a live share,
 *  - pressing it enqueues the links (start) — the queue takes over,
 *  - the page then closes the session, lands the window on the app home
 *    and moves the task behind the sharing app (BackHandler.exitApp()),
 *  - the close button does the same WITHOUT downloading,
 *  - a share without links shows the no-link message and leaves quietly,
 *  - a go=1 handoff session (card press) exits fast instead of lingering,
 *  - (v5.3.1) coming back to an un-acted page from the launcher/recents
 *    drops the stale session and lands on the app home — without moving
 *    the task back.
 */

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    back: jest.fn(),
    replace: mockReplace,
    navigate: jest.fn(),
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../ui/Icon', () => ({
  Icon: () => null,
}));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: new Proxy(
    {},
    {
      get: (_target, prop: string) => prop,
    },
  ),
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));

jest.mock('../services/downloader', () => ({
  // a never-settling handle keeps enqueued items quietly in the queue
  startLinkDownload: jest.fn(() => ({
    result: new Promise(() => {}),
    cancel: async () => {},
  })),
}));

let appStateHandler: ((next: string) => void) | null = null;
jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, handler: (next: string) => void) => {
  appStateHandler = handler;
  return { remove: jest.fn() };
}) as never);

const exitAppMock = jest.fn();
jest.spyOn(BackHandler, 'exitApp').mockImplementation(exitAppMock);
jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });

const IG = 'https://www.instagram.com/reel/abc123/';
const TT = 'https://www.tiktok.com/@user/video/999';

function openShare(urls: string[]) {
  useShareInStore
    .getState()
    .handleIncomingUrl(`myreels://share-in?text=${encodeURIComponent(urls.join('\n'))}`);
}

beforeEach(() => {
  jest.clearAllMocks();
  appStateHandler = null;
  useLockStore.setState({ locked: false });
  useShareInStore.setState({ visible: false, urls: [], boundIds: [], pending: [], handoff: false });
  // The queue mock: enqueue actually appends items so the pill's start()
  // can bind them (the real store does the same).
  useDownloadQueueStore.setState({
    items: [],
    enqueue: jest.fn((entries: readonly { input: string }[]) => {
      const items = useDownloadQueueStore.getState().items;
      const fresh = entries.map((e, i) => ({
        id: `q${items.length + i + 1}`,
        label: e.input,
        input: e.input,
        source: 'share' as const,
        status: 'downloading' as const,
        progress: null,
        speedBps: null,
        error: null,
        addedAt: Date.now(),
      }));
      useDownloadQueueStore.setState({ items: [...items, ...fresh] });
      return { added: fresh.length, skipped: 0 };
    }),
  });
});

describe('share-in page (v5.4)', () => {
  it('renders one download button for a live share', async () => {
    openShare([IG]);
    const tree = await render(<ShareInRoute />);
    expect(tree.getByText('تنزيل')).toBeTruthy();
    expect(tree.queryByText('لم يتم العثور على رابط في المحتوى المشترك')).toBeNull();
  });

  it('pressing تنزيل enqueues the links and exits behind the sharing app', async () => {
    openShare([IG, TT]);
    const tree = await render(<ShareInRoute />);

    fireEvent.press(tree.getByText('تنزيل (2)'));

    // The queue was fed with BOTH links…
    const enqueue = useDownloadQueueStore.getState().enqueue as jest.Mock;
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0][0].map((e: { input: string }) => e.input)).toEqual([IG, TT]);

    // …the session closes, the window lands on the app home and the task
    // moves behind the sharing app (after the «أُضيف» confirmation lingers).
    await waitFor(
      () => {
        expect(useShareInStore.getState().visible).toBe(false);
        expect(exitAppMock).toHaveBeenCalled();
      },
      { timeout: 3000 },
    );
  });

  it('the close button exits WITHOUT downloading', async () => {
    openShare([IG]);
    const tree = await render(<ShareInRoute />);

    fireEvent.press(tree.getByLabelText('إغلاق'));

    await waitFor(() => {
      expect(useShareInStore.getState().visible).toBe(false);
      expect(exitAppMock).toHaveBeenCalled();
    });
    const enqueue = useDownloadQueueStore.getState().enqueue as jest.Mock;
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('a share without any link says so instead of a download button', async () => {
    openShare([]);
    // No URL in the text → the store keeps the session closed…
    expect(useShareInStore.getState().visible).toBe(false);
    // …but the pill still covers the "visible + empty" shape defensively.
    useShareInStore.setState({ visible: true, urls: [], boundIds: [] });
    const tree = await render(<ShareInRoute />);
    expect(tree.getByText('لم يتم العثور على رابط في المحتوى المشترك')).toBeTruthy();
    expect(tree.queryByText('تنزيل')).toBeNull();
  });

  it('already-started sessions (auto-download setting) do not re-offer the button', async () => {
    openShare([IG]);
    useShareInStore.setState({ boundIds: ['q1'] });
    const tree = await render(<ShareInRoute />);
    expect(tree.queryByText('تنزيل')).toBeNull();
    expect(tree.getByText('أُضيف إلى الطابور — سيصلك الإشعار في انستجرام')).toBeTruthy();
  });

  it('a go=1 handoff (card press) exits fast instead of lingering', async () => {
    useShareInStore.setState({ visible: true, urls: [IG], boundIds: ['q1'], handoff: true });
    await render(<ShareInRoute />);
    // HANDOFF_EXIT_MS is 300ms — the exit (close + replace('/') +
    // BackHandler.exitApp) must already be done well under the normal
    // 1100ms linger.
    await waitFor(
      () => {
        expect(useShareInStore.getState().visible).toBe(false);
        expect(mockReplace).toHaveBeenCalledWith('/');
        expect(exitAppMock).toHaveBeenCalled();
      },
      { timeout: 800 },
    );
  });

  it('returning from the launcher to an un-acted page resets to the app home (no task move)', async () => {
    openShare([IG]);
    await render(<ShareInRoute />);
    mockReplace.mockClear();

    appStateHandler?.('background');
    appStateHandler?.('active');

    expect(useShareInStore.getState().visible).toBe(false);
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(exitAppMock).not.toHaveBeenCalled();
  });

  it('an active event without a prior background (share arrival) leaves the pill alone', async () => {
    openShare([IG]);
    await render(<ShareInRoute />);

    appStateHandler?.('active');

    expect(useShareInStore.getState().visible).toBe(true);
  });

  it('a started session ignores the launcher return (the exit is already running)', async () => {
    openShare([IG]);
    useShareInStore.setState({ boundIds: ['q1'] });
    await render(<ShareInRoute />);

    appStateHandler?.('background');
    appStateHandler?.('active');

    expect(useShareInStore.getState().visible).toBe(true);
  });
});

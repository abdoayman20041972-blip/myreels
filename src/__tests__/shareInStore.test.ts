import { useShareInStore } from '../state/shareInStore';
import { useDownloadQueueStore } from '../state/downloadQueueStore';
import { useLockStore } from '../state/lockStore';
import { useSettingsStore } from '../state/settingsStore';

/**
 * v5.1 — the share-in store: deep-link parsing, the lock stash + replay,
 * queue binding and the auto-download setting. Services are mocked at the
 * module boundary.
 */

jest.mock('../data/db', () => {
  const fakeDb = { __fake: true };
  return {
    openDatabase: jest.fn(async () => fakeDb),
  };
});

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
  resolveVideoOptions: jest.fn(),
  startDownload: jest.fn(),
  // v5.2 — raw links enter the queue through the failover chain; a never-
  // settling handle keeps the enqueued items quietly in 'downloading'.
  startLinkDownload: jest.fn(() => ({
    result: new Promise(() => {}),
    cancel: async () => {},
  })),
}));

const shareUrl = (url: string): string =>
  `myreels://share-in?text=${encodeURIComponent(url)}`;

function resetStores() {
  useShareInStore.setState({ visible: false, urls: [], boundIds: [], pending: [], handoff: false });
  useDownloadQueueStore.setState({ items: [] });
  useLockStore.setState({ locked: false });
}

beforeEach(() => {
  jest.clearAllMocks();
  resetStores();
});

describe('shareInStore — handleIncomingUrl', () => {
  it('parses a share-in deep link and opens the overlay with the urls', () => {
    useShareInStore
      .getState()
      .handleIncomingUrl(shareUrl('شاهد هذا https://vt.tiktok.com/ZSabc/ الآن'));
    const s = useShareInStore.getState();
    expect(s.visible).toBe(true);
    expect(s.urls).toEqual(['https://vt.tiktok.com/ZSabc/']);
  });

  it('keeps several urls from one multi-share', () => {
    useShareInStore
      .getState()
      .handleIncomingUrl(shareUrl('https://a.dev/1 و https://b.dev/2'));
    expect(useShareInStore.getState().urls).toEqual(['https://a.dev/1', 'https://b.dev/2']);
  });

  it('ignores normal in-app routes and junk links', () => {
    useShareInStore.getState().handleIncomingUrl('myreels://(tabs)');
    useShareInStore.getState().handleIncomingUrl('myreels://share-in?text=' + encodeURIComponent('لا رابط هنا'));
    expect(useShareInStore.getState().visible).toBe(false);
  });
});

describe('shareInStore — lock interaction', () => {
  it('stashes shares while locked and replays them on unlock', () => {
    useLockStore.setState({ locked: true });
    useShareInStore.getState().handleIncomingUrl(shareUrl('https://a.dev/1'));
    expect(useShareInStore.getState().visible).toBe(false);
    expect(useShareInStore.getState().pending).toEqual(['https://a.dev/1']);

    useLockStore.setState({ locked: false });
    useShareInStore.getState().releasePending();
    const s = useShareInStore.getState();
    expect(s.visible).toBe(true);
    expect(s.urls).toEqual(['https://a.dev/1']);
    expect(s.pending).toEqual([]);
  });
});

describe('shareInStore — start()', () => {
  it('enqueues the urls once and binds their queue items', () => {
    useShareInStore.setState({ visible: true, urls: ['https://a.dev/1', 'https://a.dev/2'] });
    useShareInStore.getState().start();
    const q = useDownloadQueueStore.getState().items;
    expect(q).toHaveLength(2);
    expect(useShareInStore.getState().boundIds).toEqual(q.map((i) => i.id));
    expect(q.every((i) => i.source === 'share')).toBe(true);

    // A second press must not enqueue again.
    useShareInStore.getState().start();
    expect(useDownloadQueueStore.getState().items).toHaveLength(2);
  });

  it('auto-downloads on share when the setting is on', () => {
    useSettingsStore.setState({ autoDownloadOnShare: true });
    useShareInStore.getState().handleIncomingUrl(shareUrl('https://a.dev/x'));
    expect(useShareInStore.getState().boundIds).toHaveLength(1);
    expect(useDownloadQueueStore.getState().items).toHaveLength(1);
    useSettingsStore.setState({ autoDownloadOnShare: false });
  });
});

describe('shareInStore — go=1 handoff (v5.4: the native card press)', () => {
  it('starts immediately even with auto-download OFF', () => {
    useSettingsStore.setState({ autoDownloadOnShare: false });
    useShareInStore
      .getState()
      .handleIncomingUrl(`myreels://share-in?go=1&text=${encodeURIComponent('شاهد https://a.dev/hand')}`);
    const s = useShareInStore.getState();
    expect(s.visible).toBe(true);
    expect(s.handoff).toBe(true);
    expect(s.urls).toEqual(['https://a.dev/hand']);
    expect(s.boundIds).toHaveLength(1);
    expect(useDownloadQueueStore.getState().items).toHaveLength(1);
  });

  it('marks a plain (no go) share as NOT a handoff', () => {
    useShareInStore.getState().handleIncomingUrl(shareUrl('https://a.dev/plain'));
    expect(useShareInStore.getState().handoff).toBe(false);
    expect(useDownloadQueueStore.getState().items).toHaveLength(0);
  });

  it('close() resets the handoff flag', () => {
    useSettingsStore.setState({ autoDownloadOnShare: false });
    useShareInStore.getState().handleIncomingUrl(`myreels://share-in?go=1&text=${encodeURIComponent('https://a.dev/x')}`);
    expect(useShareInStore.getState().handoff).toBe(true);
    useShareInStore.getState().close();
    expect(useShareInStore.getState().handoff).toBe(false);
  });
});

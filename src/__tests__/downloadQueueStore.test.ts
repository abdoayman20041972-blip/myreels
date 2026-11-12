import { waitFor } from '@testing-library/react-native';
import { useDownloadQueueStore } from '../state/downloadQueueStore';
import { useSettingsStore } from '../state/settingsStore';
import { useUiStore } from '../state/uiStore';
import { startDownload, startLinkDownload, type DownloadHandle, type LinkDownloadHandle } from '../services/downloader';
import type { VideoCandidate } from '../domain/videoUrl';

/**
 * v5.1/v5.2 — the download queue store: bounded concurrency, carousel split
 * via onResolved, tunnel-filename labels, dedup, cancel and retry. The
 * downloader service is mocked at the module boundary with
 * manually-resolved promises so the scheduling is observable step by step.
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
  startDownload: jest.fn(),
  startLinkDownload: jest.fn(),
}));

const startDownloadMock = startDownload as jest.MockedFunction<typeof startDownload>;
const startLinkMock = startLinkDownload as jest.MockedFunction<typeof startLinkDownload>;

type DeferredOutcome =
  | { status: 'ok'; filename: string }
  | { status: 'cancelled' }
  | { status: 'no-video'; reason: 'unknown' };

function deferredLink() {
  let resolve!: (value: DeferredOutcome) => void;
  const result = new Promise<DeferredOutcome>((r) => {
    resolve = r;
  });
  return {
    handle: { result, cancel: async () => {} } as LinkDownloadHandle,
    resolve,
  };
}

function fileCandidate(url: string): VideoCandidate {
  return { url, label: 'الأصلية', height: null, kind: 'file' };
}

let pending: ((value: DeferredOutcome) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  useDownloadQueueStore.setState({ items: [] });
  useSettingsStore.setState({ cobaltServers: [], hydrated: true });
  pending = null;
  startLinkMock.mockImplementation((_input, _servers, options) => {
    const { handle, resolve } = deferredLink();
    pending = resolve;
    // The real service fires onResolved after its resolution pass — do the
    // same so label adoption / carousel split run through the store's hook.
    options?.onResolved?.({ candidates: [fileCandidate('https://dl.dev/v')], viaServerUrl: null });
    return handle;
  });
  startDownloadMock.mockImplementation(
    () => ({ result: new Promise(() => {}), cancel: async () => {} }) as unknown as DownloadHandle,
  );
});

describe('downloadQueueStore — concurrency', () => {
  it('runs at most 2 items at once and starts the third when a slot frees', async () => {
    const d1 = deferredLink();
    const d2 = deferredLink();
    const d3 = deferredLink();
    const handles = [d1, d2, d3];
    let i = 0;
    startLinkMock.mockImplementation((_input, _servers, options) => {
      const h = handles[i++];
      options?.onResolved?.({ candidates: [fileCandidate(`https://dl.dev/${i}`)], viaServerUrl: null });
      return h.handle;
    });

    const r = useDownloadQueueStore
      .getState()
      .enqueue([
        { input: 'https://a.dev/1', source: 'links' },
        { input: 'https://a.dev/2', source: 'links' },
        { input: 'https://a.dev/3', source: 'links' },
      ]);
    expect(r).toEqual({ added: 3, skipped: 0 });

    await waitFor(() => expect(startLinkMock).toHaveBeenCalledTimes(2));
    const items = useDownloadQueueStore.getState().items;
    expect(items.filter((x) => x.status === 'downloading')).toHaveLength(2);
    expect(items.filter((x) => x.status === 'queued')).toHaveLength(1);

    d1.resolve({ status: 'ok', filename: 'a.mp4' });
    await waitFor(() => expect(startLinkMock).toHaveBeenCalledTimes(3));
    await waitFor(() => {
      const s = useDownloadQueueStore.getState().items;
      expect(s.filter((x) => x.status === 'downloading')).toHaveLength(2);
      expect(s.filter((x) => x.status === 'done')).toHaveLength(1);
    });

    d2.resolve({ status: 'ok', filename: 'b.mp4' });
    d3.resolve({ status: 'ok', filename: 'c.mp4' });
    await waitFor(() => {
      const s = useDownloadQueueStore.getState().items;
      expect(s.filter((x) => x.status === 'done')).toHaveLength(3);
    });
    expect(useUiStore.getState().downloadActive).toBe(false);
  });
});

describe('downloadQueueStore — resolution hooks', () => {
  it('adopts a tunnel filename as the live item label', async () => {
    startLinkMock.mockImplementation((_input, _servers, options) => {
      const { handle, resolve } = deferredLink();
      options?.onResolved?.({
        candidates: [{ ...fileCandidate('https://dl.dev/v'), filename: 'reel-123.mp4' }],
        viaServerUrl: 'https://s1.dev',
      });
      pending = resolve;
      return handle;
    });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/1', source: 'links' }]);
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].label).toBe('reel-123.mp4');
    });
    pending!({ status: 'ok', filename: 'reel-123.mp4' });
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('done');
    });
  });

  it('splits a social carousel into one item per video', async () => {
    const carousel: VideoCandidate[] = [
      { url: 'https://x.dev/c1', label: 'فيديو 1', height: null, kind: 'file' },
      { url: 'https://x.dev/c2', label: 'فيديو 2', height: null, kind: 'file' },
      { url: 'https://x.dev/c3', label: 'فيديو 3', height: null, kind: 'file' },
    ];
    startLinkMock.mockImplementation((_input, _servers, options) => {
      const { handle, resolve } = deferredLink();
      options?.onResolved?.({ candidates: carousel, viaServerUrl: 'https://s1.dev' });
      pending = resolve;
      return handle;
    });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/carousel', source: 'links' }]);
    await waitFor(() => {
      const items = useDownloadQueueStore.getState().items;
      expect(items).toHaveLength(3);
      expect(items.map((x) => x.label)).toEqual(['فيديو 1', 'فيديو 2', 'فيديو 3']);
    });
    // The carousel rest items are direct candidates — no second link flow.
    expect(startDownloadMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://x.dev/c2' }),
      expect.any(Function),
    );
    pending!({ status: 'ok', filename: 'c1.mp4' });
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('done');
    });
  });

  it('marks a no-video link as failed with the mapped Arabic reason', async () => {
    startLinkMock.mockImplementation(() => ({
      result: Promise.resolve({ status: 'no-video' as const, reason: 'cobalt-local-down' as const }),
      cancel: async () => {},
    }));
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/x', source: 'links' }]);
    await waitFor(() => {
      const item = useDownloadQueueStore.getState().items[0];
      expect(item.status).toBe('failed');
      expect(item.error).toBeTruthy();
    });
  });

  it('downloads a direct candidate without the link flow (GitHub files)', async () => {
    useDownloadQueueStore.getState().enqueue([
      {
        input: 'https://raw.githubusercontent.com/u/r/main/v.mp4',
        label: 'v.mp4',
        candidate: fileCandidate('https://raw.githubusercontent.com/u/r/main/v.mp4'),
        source: 'github',
      },
    ]);
    await waitFor(() => expect(startDownloadMock).toHaveBeenCalled());
    expect(startLinkMock).not.toHaveBeenCalled();
  });
});

describe('downloadQueueStore — item control', () => {
  it('skips inputs that are already queued or downloading', () => {
    const r = useDownloadQueueStore
      .getState()
      .enqueue([
        { input: 'https://a.dev/1', source: 'links' },
        { input: 'https://a.dev/1', source: 'links' },
      ]);
    expect(r).toEqual({ added: 1, skipped: 1 });
    expect(useDownloadQueueStore.getState().items).toHaveLength(1);
  });

  it('cancels a queued item while the first two keep downloading', async () => {
    // Downloads never settle, so items 1+2 stay "downloading" and item 3
    // stays "queued" — a stable setup for cancelling the waiter.
    startLinkMock.mockImplementation((_input, _servers, options) => {
      options?.onResolved?.({ candidates: [fileCandidate('https://dl.dev/v')], viaServerUrl: null });
      return {
        result: new Promise(() => {}),
        cancel: async () => {},
      };
    });
    useDownloadQueueStore.getState().enqueue([
      { input: 'https://a.dev/1', source: 'links' },
      { input: 'https://a.dev/2', source: 'links' },
      { input: 'https://a.dev/3', source: 'links' },
    ]);
    await waitFor(() => expect(startLinkMock).toHaveBeenCalledTimes(2));

    const queued = useDownloadQueueStore.getState().items.find((x) => x.status === 'queued');
    expect(queued).toBeTruthy();
    useDownloadQueueStore.getState().cancelItem(queued!.id);
    expect(
      useDownloadQueueStore.getState().items.find((x) => x.id === queued!.id)?.status,
    ).toBe('cancelled');
    expect(
      useDownloadQueueStore.getState().items.filter((x) => x.status === 'downloading'),
    ).toHaveLength(2);
  });

  it('keeps an item cancelled when a stale outcome arrives afterwards', async () => {
    // The user cancels while the item is still resolving (no handle yet):
    // the eventual outcome must NOT flip the item back to done/failed.
    let lateResolve: ((v: DeferredOutcome) => void) | null = null;
    startLinkMock.mockImplementation((_input, _servers, options) => {
      const { handle, resolve } = deferredLink();
      options?.onResolved?.({ candidates: [fileCandidate('https://dl.dev/v')], viaServerUrl: null });
      lateResolve = resolve;
      return handle;
    });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/1', source: 'links' }]);
    await waitFor(() => expect(startLinkMock).toHaveBeenCalledTimes(1));

    const id = useDownloadQueueStore.getState().items[0].id;
    useDownloadQueueStore.getState().cancelItem(id);
    lateResolve!({ status: 'ok', filename: 'late.mp4' });
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('cancelled');
    });
  });

  it('retries a failed item and it succeeds on the second attempt', async () => {
    startLinkMock.mockImplementation(() => ({
      result: Promise.resolve({ status: 'no-video' as const, reason: 'unknown' as const }),
      cancel: async () => {},
    }));
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/1', source: 'links' }]);
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('failed');
    });

    const d = deferredLink();
    startLinkMock.mockImplementation((_input, _servers, options) => {
      options?.onResolved?.({ candidates: [fileCandidate('https://dl.dev/ok')], viaServerUrl: null });
      return d.handle;
    });
    useDownloadQueueStore.getState().retryItem(useDownloadQueueStore.getState().items[0].id);
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('downloading');
    });
    d.resolve({ status: 'ok', filename: 'ok.mp4' });
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('done');
    });
  });

  it('clearFinished drops only settled items', async () => {
    startLinkMock.mockImplementation(() => ({
      result: Promise.resolve({ status: 'no-video' as const, reason: 'unknown' as const }),
      cancel: async () => {},
    }));
    useDownloadQueueStore.getState().enqueue([
      { input: 'https://a.dev/1', source: 'links' },
    ]);
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('failed');
    });

    // One still-active item must survive the sweep.
    startLinkMock.mockImplementation((_input, _servers, options) => {
      options?.onResolved?.({ candidates: [fileCandidate('https://dl.dev/v')], viaServerUrl: null });
      return { result: new Promise(() => {}), cancel: async () => {} };
    });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/2', source: 'links' }]);
    await waitFor(() => {
      expect(
        useDownloadQueueStore.getState().items.filter((x) => x.status === 'downloading'),
      ).toHaveLength(1);
    });

    useDownloadQueueStore.getState().clearFinished();
    const items = useDownloadQueueStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0].status).toBe('downloading');
  });
});

describe('v5.7 — superseded runs (cancel → retry race)', () => {
  it('drops the OLD run\'s outcome instead of clobbering the fresh one', async () => {
    const first = deferredLink();
    const second = deferredLink();
    const cancels: number[] = [];
    let i = 0;
    startLinkMock.mockImplementation((_input, _servers, options) => {
      const d = [first, second][i++];
      options?.onResolved?.({ candidates: [fileCandidate('https://dl.dev/v')], viaServerUrl: null });
      return {
        result: d.handle.result,
        cancel: async () => {
          cancels.push(i);
        },
      } as LinkDownloadHandle;
    });

    useDownloadQueueStore
      .getState()
      .enqueue([{ input: 'https://a.dev/race', source: 'links' }]);
    const id = useDownloadQueueStore.getState().items[0].id;
    expect(useDownloadQueueStore.getState().items[0].status).toBe('downloading');

    // Cancel, then retry BEFORE the old run finishes winding down.
    useDownloadQueueStore.getState().cancelItem(id);
    expect(useDownloadQueueStore.getState().items[0].status).toBe('cancelled');
    useDownloadQueueStore.getState().retryItem(id);
    expect(useDownloadQueueStore.getState().items[0].status).toBe('downloading');

    // The OLD run settles cancelled — it must NOT flip the fresh run back.
    first.resolve({ status: 'cancelled' });
    await Promise.resolve();
    await Promise.resolve();
    expect(useDownloadQueueStore.getState().items[0].status).toBe('downloading');

    // The new handle is still cancelable (the old run never deleted it):
    // cancel #1 reached the OLD handle, cancel #2 reaches the NEW one.
    useDownloadQueueStore.getState().cancelItem(id);
    expect(useDownloadQueueStore.getState().items[0].status).toBe('cancelled');
    expect(cancels).toEqual([1, 2]);
  });
});

describe('v5.7 — carousel split happens once per item', () => {
  it('a failover pass that re-resolves the same carousel does not duplicate the tail', async () => {
    const carousel: VideoCandidate[] = [
      { url: 'https://cdn.dev/1', label: 'فيديو 1', height: null, kind: 'file' },
      { url: 'https://cdn.dev/2', label: 'فيديو 2', height: null, kind: 'file' },
      { url: 'https://cdn.dev/3', label: 'فيديو 3', height: null, kind: 'file' },
    ];
    startLinkMock.mockImplementation((_input, _servers, options) => {
      const { handle, resolve } = deferredLink();
      // The REAL failover chain re-resolves the link on a later pass and
      // fires onResolved again with an equivalent carousel — twice here.
      options?.onResolved?.({ candidates: carousel, viaServerUrl: 'https://s1.dev' });
      options?.onResolved?.({ candidates: carousel, viaServerUrl: 'https://s2.dev' });
      pending = resolve;
      return handle;
    });

    useDownloadQueueStore
      .getState()
      .enqueue([{ input: 'https://a.dev/carousel', source: 'links' }]);

    await waitFor(() => {
      // Parent + 2 children — the second pass did NOT enqueue the tail again.
      expect(useDownloadQueueStore.getState().items).toHaveLength(3);
    });
    const items = useDownloadQueueStore.getState().items;
    expect(items.map((x) => x.input).filter((x) => x === 'https://cdn.dev/2')).toHaveLength(1);
  });
});

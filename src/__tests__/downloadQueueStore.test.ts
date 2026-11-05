import { waitFor } from '@testing-library/react-native';
import { useDownloadQueueStore } from '../state/downloadQueueStore';
import { useSettingsStore } from '../state/settingsStore';
import { useUiStore } from '../state/uiStore';
import { resolveVideoOptions, startDownload } from '../services/downloader';
import type { VideoCandidate } from '../domain/videoUrl';

/**
 * v5.1 — the download queue store: bounded concurrency, carousel split,
 * auto best-quality pick, dedup, cancel and retry. The downloader service
 * is mocked at the module boundary with manually-resolved promises so the
 * scheduling is observable step by step.
 */

jest.mock('../data/db', () => {
  const fakeDb = { __fake: true };
  return {
    openDatabase: jest.fn(async () => fakeDb),
    getDb: jest.fn(async () => fakeDb),
    resetDatabaseSingleton: jest.fn(),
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
}));

const startDownloadMock = startDownload as jest.MockedFunction<typeof startDownload>;
const resolveMock = resolveVideoOptions as jest.MockedFunction<typeof resolveVideoOptions>;

type DeferredOutcome = { status: 'ok'; filename: string } | { status: 'cancelled' };

function deferredDownload() {
  let resolve!: (value: DeferredOutcome) => void;
  const result = new Promise<DeferredOutcome>((r) => {
    resolve = r;
  });
  return {
    handle: { result, cancel: async () => {} },
    resolve,
  };
}

function fileCandidate(url: string): VideoCandidate {
  return { url, label: 'الأصلية', height: null, kind: 'file' };
}

beforeEach(() => {
  jest.clearAllMocks();
  useDownloadQueueStore.setState({ items: [] });
  useSettingsStore.setState({ cobaltServers: [], hydrated: true });
  resolveMock.mockImplementation(async (input: string) => ({
    status: 'ok' as const,
    candidates: [fileCandidate(`https://dl.dev/${encodeURIComponent(input)}`)],
  }));
  startDownloadMock.mockImplementation(() => {
    const { handle } = deferredDownload();
    return handle;
  });
});

describe('downloadQueueStore — concurrency', () => {
  it('runs at most 2 items at once and starts the third when a slot frees', async () => {
    const d1 = deferredDownload();
    const d2 = deferredDownload();
    const d3 = deferredDownload();
    const handles = [d1, d2, d3];
    let i = 0;
    startDownloadMock.mockImplementation(() => handles[i++].handle);

    const r = useDownloadQueueStore
      .getState()
      .enqueue([
        { input: 'https://a.dev/1', source: 'links' },
        { input: 'https://a.dev/2', source: 'links' },
        { input: 'https://a.dev/3', source: 'links' },
      ]);
    expect(r).toEqual({ added: 3, skipped: 0 });

    await waitFor(() => expect(startDownloadMock).toHaveBeenCalledTimes(2));
    const items = useDownloadQueueStore.getState().items;
    expect(items.filter((x) => x.status === 'downloading')).toHaveLength(2);
    expect(items.filter((x) => x.status === 'queued')).toHaveLength(1);

    d1.resolve({ status: 'ok', filename: 'a.mp4' });
    await waitFor(() => expect(startDownloadMock).toHaveBeenCalledTimes(3));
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

describe('downloadQueueStore — resolution', () => {
  it('picks the tallest variant automatically', async () => {
    resolveMock.mockResolvedValue({
      status: 'ok',
      candidates: [
        { url: 'https://x.dev/360', label: '360p', height: 360, kind: 'hls' },
        { url: 'https://x.dev/1080', label: '1080p', height: 1080, kind: 'hls' },
      ],
    });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/1', source: 'links' }]);
    await waitFor(() =>
      expect(startDownloadMock).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://x.dev/1080' }),
        expect.any(Function),
      ),
    );
  });

  it('splits a social carousel into one item per video', async () => {
    resolveMock.mockResolvedValue({
      status: 'ok',
      candidates: [
        { url: 'https://x.dev/c1', label: 'فيديو 1', height: null, kind: 'file' },
        { url: 'https://x.dev/c2', label: 'فيديو 2', height: null, kind: 'file' },
        { url: 'https://x.dev/c3', label: 'فيديو 3', height: null, kind: 'file' },
      ],
    });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/carousel', source: 'links' }]);
    await waitFor(() => {
      const items = useDownloadQueueStore.getState().items;
      expect(items).toHaveLength(3);
      expect(items.map((x) => x.label)).toEqual(['فيديو 1', 'فيديو 2', 'فيديو 3']);
    });
    // Only the first carousel item downloads right away (concurrency 2 but
    // the extra items were appended while the first was already running).
    expect(startDownloadMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://x.dev/c1' }),
      expect.any(Function),
    );
  });

  it('marks a no-video link as failed with the mapped Arabic reason', async () => {
    resolveMock.mockResolvedValue({ status: 'no-video', reason: 'cobalt-local-down' });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/x', source: 'links' }]);
    await waitFor(() => {
      const item = useDownloadQueueStore.getState().items[0];
      expect(item.status).toBe('failed');
      expect(item.error).toBeTruthy();
    });
  });

  it('downloads a direct candidate without resolving (GitHub files)', async () => {
    useDownloadQueueStore.getState().enqueue([
      {
        input: 'https://raw.githubusercontent.com/u/r/main/v.mp4',
        label: 'v.mp4',
        candidate: fileCandidate('https://raw.githubusercontent.com/u/r/main/v.mp4'),
        source: 'github',
      },
    ]);
    await waitFor(() => expect(startDownloadMock).toHaveBeenCalled());
    expect(resolveMock).not.toHaveBeenCalled();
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
    startDownloadMock.mockImplementation(() => ({
      result: new Promise(() => {}),
      cancel: async () => {},
    }));
    useDownloadQueueStore.getState().enqueue([
      { input: 'https://a.dev/1', source: 'links' },
      { input: 'https://a.dev/2', source: 'links' },
      { input: 'https://a.dev/3', source: 'links' },
    ]);
    await waitFor(() => expect(startDownloadMock).toHaveBeenCalledTimes(2));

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

  it('retries a failed item and it succeeds on the second attempt', async () => {
    resolveMock.mockResolvedValue({ status: 'no-video', reason: 'unknown' });
    useDownloadQueueStore.getState().enqueue([{ input: 'https://a.dev/1', source: 'links' }]);
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('failed');
    });

    const d = deferredDownload();
    startDownloadMock.mockImplementation(() => d.handle);
    resolveMock.mockResolvedValue({
      status: 'ok',
      candidates: [fileCandidate('https://dl.dev/ok')],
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
    resolveMock.mockResolvedValue({ status: 'no-video', reason: 'unknown' });
    useDownloadQueueStore.getState().enqueue([
      { input: 'https://a.dev/1', source: 'links' },
    ]);
    await waitFor(() => {
      expect(useDownloadQueueStore.getState().items[0].status).toBe('failed');
    });

    // One still-active item must survive the sweep.
    resolveMock.mockImplementation(() => new Promise(() => {}));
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

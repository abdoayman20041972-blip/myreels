import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { DownloadGroup } from '../features/settings/groups/DownloadGroup';
import { resolveVideoOptions, startDownload, startLinkDownload } from '../services/downloader';
import { listRepoVideoFiles, searchGithubRepos } from '../services/github';
import { useDownloadQueueStore } from '../state/downloadQueueStore';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';
import type { VideoCandidate } from '../domain/videoUrl';

/**
 * v5.0 download-center group wiring tests: the three tabs render, the link
 * flow actually calls the resolver + downloader, the GitHub flow goes
 * search -> repo -> file -> download, and the servers tab manages the real
 * settings store. Services are mocked at the module boundary.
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

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../services/downloader', () => ({
  resolveVideoOptions: jest.fn(),
  startDownload: jest.fn(),
  startLinkDownload: jest.fn(),
}));

jest.mock('../services/github', () => ({
  searchGithubRepos: jest.fn(),
  listRepoVideoFiles: jest.fn(),
}));

const startDownloadMock = startDownload as jest.MockedFunction<typeof startDownload>;
const resolveMock = resolveVideoOptions as jest.MockedFunction<typeof resolveVideoOptions>;
const startLinkMock = startLinkDownload as jest.MockedFunction<typeof startLinkDownload>;
const searchMock = searchGithubRepos as jest.MockedFunction<typeof searchGithubRepos>;
const listMock = listRepoVideoFiles as jest.MockedFunction<typeof listRepoVideoFiles>;

function mockHandle() {
  return {
    result: Promise.resolve({ status: 'ok' as const, filename: 'a.mp4' }),
    cancel: async () => {},
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  startLinkMock.mockImplementation(() => mockHandle());
  useSettingsStore.setState({ cobaltServers: [], hydrated: true });
  useDownloadQueueStore.setState({ items: [] });
});

describe('DownloadGroup — link tab', () => {
  it('renders the link tab by default with input and download button', async () => {
    const screen = await render(<DownloadGroup />);
    expect(screen.getByPlaceholderText(strings.downloadPlaceholder)).toBeTruthy();
    expect(screen.getByText(strings.downloadButton)).toBeTruthy();
    await screen.unmount();
  });

  it('resolves the link and starts the download with the server chain from the store', async () => {
    useSettingsStore.setState({
      cobaltServers: [{ url: 'http://127.0.0.1:9000' }],
    });
    const candidate: VideoCandidate = {
      url: 'https://x.dev/v.mp4',
      label: 'الأصلية',
      height: null,
      kind: 'file',
    };
    resolveMock.mockResolvedValue({ status: 'ok', candidates: [candidate] });

    const screen = await render(<DownloadGroup />);
    await fireEvent.changeText(screen.getByPlaceholderText(strings.downloadPlaceholder), 'https://x.dev/v.mp4');
    await fireEvent.press(screen.getByText(strings.downloadButton));

    await waitFor(() => {
      expect(resolveMock).toHaveBeenCalledWith(
        'https://x.dev/v.mp4',
        expect.arrayContaining([expect.objectContaining({ url: 'http://127.0.0.1:9000' })]),
      );
      // v5.2 — the picked candidate seeds the failover-capable link flow.
      expect(startLinkMock).toHaveBeenCalledWith(
        'https://x.dev/v.mp4',
        expect.arrayContaining([expect.objectContaining({ url: 'http://127.0.0.1:9000' })]),
        expect.objectContaining({
          seedCandidate: expect.objectContaining({
            candidate: expect.objectContaining({ url: 'https://x.dev/v.mp4' }),
            viaServerUrl: null,
          }),
        }),
      );
    });
    await screen.unmount();
  });
});

describe('DownloadGroup — GitHub tab', () => {
  it('searches, lists repos, browses their files and downloads one', async () => {
    searchMock.mockResolvedValue({
      status: 'ok',
      repos: [{ owner: 'u', repo: 'sample-videos', description: 'desc', stars: 7, defaultBranch: 'main' }],
    });
    listMock.mockResolvedValue({
      status: 'ok',
      truncated: false,
      files: [
        {
          name: 'clip.mp4',
          path: 'videos/clip.mp4',
          sizeBytes: 5_000_000,
          url: 'https://raw.githubusercontent.com/u/sample-videos/main/videos/clip.mp4',
          source: 'tree',
        },
      ],
    });

    const screen = await render(<DownloadGroup />);
    await fireEvent.press(screen.getByText(strings.tabGithub));

    await fireEvent.changeText(screen.getByPlaceholderText(strings.ghSearchPlaceholder), 'sample videos');
    await fireEvent.press(screen.getByText(strings.ghSearchButton));

    await waitFor(() => expect(screen.getByText('u/sample-videos')).toBeTruthy());
    await fireEvent.press(screen.getByText('u/sample-videos'));

    await waitFor(() => expect(screen.getByText('clip.mp4')).toBeTruthy());
    expect(screen.getByText('4.8 MB')).toBeTruthy();
    await fireEvent.press(screen.getByText('clip.mp4'));

    await waitFor(() => {
      expect(startLinkMock).toHaveBeenCalledWith(
        'https://raw.githubusercontent.com/u/sample-videos/main/videos/clip.mp4',
        [],
        expect.objectContaining({
          seedCandidate: expect.objectContaining({
            candidate: expect.objectContaining({
              url: 'https://raw.githubusercontent.com/u/sample-videos/main/videos/clip.mp4',
              kind: 'file',
              filename: 'clip.mp4',
            }),
            viaServerUrl: null,
          }),
        }),
      );
    });
    await screen.unmount();
  });

  it('survives a rate-limited search without crashing', async () => {
    searchMock.mockResolvedValue({ status: 'rate-limited' });

    const screen = await render(<DownloadGroup />);
    await fireEvent.press(screen.getByText(strings.tabGithub));
    await fireEvent.changeText(screen.getByPlaceholderText(strings.ghSearchPlaceholder), 'anything');
    await fireEvent.press(screen.getByText(strings.ghSearchButton));

    await waitFor(() => expect(searchMock).toHaveBeenCalled());
    expect(screen.getByText(strings.ghSearchButton)).toBeTruthy();
    await screen.unmount();
  });
});

describe('DownloadGroup — queue tab (v5.1)', () => {
  it('enqueues several pasted links at once and jumps to the queue tab', async () => {
    // Freeze the queue items in their resolving phase for a stable assert.
    startLinkMock.mockImplementation(() => ({ result: new Promise(() => {}), cancel: async () => {} }));
    const screen = await render(<DownloadGroup />);

    await fireEvent.changeText(
      screen.getByPlaceholderText(strings.downloadPlaceholder),
      'https://a.dev/1\nhttps://b.dev/2',
    );
    await fireEvent.press(screen.getByText(strings.downloadAllButton.replace('%1', '2')));

    const items = useDownloadQueueStore.getState().items;
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.input)).toEqual(['https://a.dev/1', 'https://b.dev/2']);

    // The tab switched to الطابور and lists both items.
    await waitFor(() => expect(screen.getByText(strings.queueHint)).toBeTruthy());
    expect(screen.getByText('a.dev')).toBeTruthy();
    expect(screen.getByText('b.dev')).toBeTruthy();
    await screen.unmount();
  });
});

describe('DownloadGroup — servers tab', () => {
  it('shows the empty state, quick-adds the Termux server and deletes it again', async () => {
    const screen = await render(<DownloadGroup />);
    await fireEvent.press(screen.getByText(strings.tabServers));

    expect(screen.getByText(strings.serversEmpty)).toBeTruthy();

    await fireEvent.press(screen.getByText(strings.serversAddTermux));
    await waitFor(() => expect(screen.getByText('http://127.0.0.1:9000')).toBeTruthy());
    expect(useSettingsStore.getState().cobaltServers).toEqual([{ url: 'http://127.0.0.1:9000' }]);

    // The delete button is identified by its accessibility label (icon-only).
    await fireEvent.press(screen.getByLabelText(strings.serverRemoveLabel));
    await waitFor(() => expect(screen.queryByText('http://127.0.0.1:9000')).toBeNull());
    expect(useSettingsStore.getState().cobaltServers).toEqual([]);
    await screen.unmount();
  });
});

import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { StatsGroup } from '../features/settings/groups/StatsGroup';
import { getWatchAggregatesSince } from '../data/videosRepo';
import { useLibraryStore } from '../state/libraryStore';
import { strings } from '../ui/strings.ar';

/**
 * S-06 acceptance pack — the stats screen's nested scroller:
 *
 * [group].tsx already wraps EVERY group body in one ScrollView; StatsGroup
 * rendered a SECOND vertical ScrollView inside it (with its own
 * RefreshControl). On Android that fights the outer scroller (jumpy
 * gestures, unreliable pull-to-refresh) and doubled the bottom padding
 * (110 + insets OUTSIDE + 58 INSIDE). The body is a plain View now; the
 * refresh action lives in a key beside the «الإجمالي الكلي» caption, and
 * the shell's padding dropped the 78dp tab-bar term.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

jest.mock('../data/videosRepo', () => ({
  getWatchAggregatesSince: jest.fn(),
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

const agg = (videoId: string, ms: number, plays = 1) => ({
  video_id: videoId,
  folder_id: 'f1',
  display: `video ${videoId}`,
  total_ms: ms,
  plays,
});

describe('StatsGroup scroller + refresh (S-06)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getWatchAggregatesSince as jest.Mock).mockResolvedValue([]);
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

  it('renders a plain View — NO nested vertical ScrollView', async () => {
    const screen = await render(<StatsGroup />);
    await waitFor(() => {
      expect(screen.getByText(strings.statsAllTime)).toBeTruthy();
    });
    // Host names: ScrollView → RCTScrollView, RefreshControl → RCTRefreshControl.
    expect(screen.root!.queryAll((node) => node.type === 'RCTScrollView')).toHaveLength(0);
    expect(screen.root!.queryAll((node) => node.type === 'RCTRefreshControl')).toHaveLength(0);
  });

  it('offers the refresh key beside the «الإجمالي الكلي» caption', async () => {
    const screen = await render(<StatsGroup />);
    await waitFor(() => {
      expect(screen.getByLabelText(strings.statsRefresh)).toBeTruthy();
    });
    expect(screen.getByText(strings.statsAllTime)).toBeTruthy();
  });

  it('reloads the aggregates when the refresh key is pressed', async () => {
    (getWatchAggregatesSince as jest.Mock).mockResolvedValue([agg('v1', 60_000, 2)]);
    const screen = await render(<StatsGroup />);
    await waitFor(() => {
      expect(getWatchAggregatesSince).toHaveBeenCalledTimes(2); // week + all-time
    });

    fireEvent.press(screen.getByLabelText(strings.statsRefresh));
    await waitFor(() => {
      expect(getWatchAggregatesSince).toHaveBeenCalledTimes(4);
    });
  });

  it('renders the weekly lists once there is weekly data', async () => {
    (getWatchAggregatesSince as jest.Mock).mockResolvedValue([agg('v1', 3_000_000, 6)]);
    const screen = await render(<StatsGroup />);
    await waitFor(() => {
      expect(screen.getByText(strings.statsTopFoldersWeekly)).toBeTruthy();
      expect(screen.getByText(strings.statsTopVideosWeekly)).toBeTruthy();
    });
    // The all-time headline shows the domain-formatted duration.
    expect(screen.getAllByText('50 د 0 ث').length).toBeGreaterThan(0);
  });
});

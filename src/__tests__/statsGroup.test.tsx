import { StyleSheet } from 'react-native';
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

describe('StatsGroup weekly-empty middle case (S-07)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getWatchAggregatesSince as jest.Mock).mockImplementation(
      async (_db: unknown, since: number) =>
        since === 0 ? [agg('v1', 3_000_000, 6)] : [], // all-time only
    );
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

  it('explains the empty week instead of blanking the screen', async () => {
    const screen = await render(<StatsGroup />);
    await waitFor(() => {
      expect(screen.getByText(strings.statsWeeklyEmptyTitle)).toBeTruthy();
    });
    expect(screen.getByText(strings.statsWeeklyEmptyBody)).toBeTruthy();
    // The heavy «لا توجد بيانات بعد» state is for a truly empty ALL-TIME log.
    expect(screen.queryByText(strings.statsEmptyTitle)).toBeNull();
    // The weekly lists are hidden (no data) but the ALL-TIME headline shows.
    expect(screen.queryByText(strings.statsTopFoldersWeekly)).toBeNull();
    expect(screen.queryByText(strings.statsTopVideosWeekly)).toBeNull();
    expect(screen.getAllByText('50 د 0 ث').length).toBeGreaterThan(0);
  });

  it('keeps the heavy empty state when even the ALL-TIME log is empty', async () => {
    (getWatchAggregatesSince as jest.Mock).mockResolvedValue([]);
    const screen = await render(<StatsGroup />);
    await waitFor(() => {
      expect(screen.getByText(strings.statsEmptyTitle)).toBeTruthy();
    });
    expect(screen.queryByText(strings.statsWeeklyEmptyTitle)).toBeNull();
  });
});

describe('HeadlineCard font safety (S-07)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getWatchAggregatesSince as jest.Mock).mockResolvedValue([agg('v1', 2_757_000, 57)]);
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

  it('shrinks to at most 0.75× from a 15pt base — «45 د 57 ث» fits whole', async () => {
    const screen = await render(<StatsGroup />);
    await waitFor(() => {
      expect(screen.getByText(strings.statsAllTime)).toBeTruthy();
    });
    const scaled = screen.root!.queryAll((node) => node.props.minimumFontScale === 0.75);
    expect(scaled.length).toBe(3); // one per headline card
    for (const text of scaled) {
      expect(StyleSheet.flatten(text.props.style).fontSize).toBe(15);
      expect(text.props.adjustsFontSizeToFit).toBe(true);
      expect(text.props.numberOfLines).toBe(1);
    }
    // The exact duration the report saw clipped («45 د 57 ث» = 2_757_000 ms).
    expect(screen.getAllByText('45 د 57 ث').length).toBeGreaterThan(0);
  });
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

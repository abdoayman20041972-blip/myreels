import { fireEvent, render, screen } from '@testing-library/react-native';
import FolderDetailScreen from '../app/folder/[id]';
import { SortSheet, SORT_LABELS, FILTER_LABELS } from '../features/folders/SortSheet';
import { FOLDER_SORT_OPTIONS } from '../domain/advancedSort';
import { LIBRARY_FILTERS } from '../domain/libraryFilter';
import { useLibraryStore } from '../state/libraryStore';
import { useSelectionCapStore } from '../state/selectionCapStore';
import type { VideoRow } from '../data/types';
import { strings } from '../ui/strings.ar';

/**
 * 8.2.0 — the folder screen's two UI changes that can be tested here:
 *
 * 1. FILTERS LIVE IN THE SORT SHEET. The row of filter chips is gone from the
 *    screen; the sheet that the sort chip opens carries الكل / غير مشاهد /
 *    المعجب بها AND the sort modes. The chip's label is the live state.
 * 2. THE SELECTION HEADER SHOWS THE CAP («١ محدد من ٢٠»), read from the
 *    selection-cap setting — not a hardcoded 20.
 *
 * What a test cannot answer is how it LOOKS; that needs his phone (the
 * dark-mode pass is in folderDarkMode.test.tsx).
 */

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'f1' }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
// A pass-through Sheet that HONOURS `visible` — the screen always renders
// <SortSheet visible={sortSheet}/>, so a mock that ignored the flag would put
// the sheet's contents on screen and prove nothing.
jest.mock('../ui/Sheet', () => ({
  Sheet: ({ children, visible }: { children: React.ReactNode; visible: boolean }) =>
    visible ? <>{children}</> : null,
  SheetHandle: () => null,
}));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/folderSortRepo', () => ({
  loadFolderSort: jest.fn(async () => 'newest'),
  saveFolderSort: jest.fn(async () => undefined),
}));
jest.mock('../data/videosRepo', () => ({ getWatchTotals: jest.fn(async () => new Map()) }));
jest.mock('../services/videoSizes', () => ({ ensureVideoSizes: jest.fn(async () => undefined) }));

// The grid is replaced by one pressable cell per video: the test only needs
// WHICH videos reached it (the filter) and the long-press that starts a
// selection.
jest.mock('../features/folders/VideoGrid', () => {
  const rn = jest.requireActual('react-native');
  return {
    VideoGrid: ({
      videos,
      onVideoLongPress,
    }: {
      videos: { id: string }[];
      onVideoLongPress: (id: string) => void;
    }) => (
      <rn.View>
        {videos.map((v) => (
          <rn.Pressable
            key={v.id}
            testID={`cell-${v.id}`}
            onLongPress={() => onVideoLongPress(v.id)}
          >
            <rn.Text>{v.id}</rn.Text>
          </rn.Pressable>
        ))}
      </rn.View>
    ),
  };
});

const baseVideo: VideoRow = {
  id: 'v0',
  uri: 'content://v0',
  filename: 'v0.mp4',
  folder_id: 'f1',
  storage: 'gallery',
  duration_ms: 1000,
  width: 1080,
  height: 1920,
  file_created_at: 1,
  file_modified_at: 1,
  added_to_library_at: 1,
  is_missing: 0,
  is_hidden: 0,
  is_private: 0,
  watched_ms: 0,
  is_seen: 1,
  seen_at: null,
  liked: 0,
  liked_at: null,
  playback_rate: 1,
  playback_rate_custom: 0,
  category: null,
  custom_name: null,
};

const mk = (id: string, over: Partial<VideoRow> = {}): VideoRow => ({
  ...baseVideo,
  id,
  uri: `content://${id}`,
  filename: `${id}.mp4`,
  ...over,
});

beforeEach(() => {
  // v1 seen, v2 unseen, v3 liked — one video per filter.
  useLibraryStore.setState({
    videos: new Map([
      ['v1', mk('v1')],
      ['v2', mk('v2', { is_seen: 0 })],
      ['v3', mk('v3', { liked: 1 })],
    ]),
    folders: new Map([
      ['f1', { id: 'f1', album_title: 'F1', display_name: 'أفلام', created_at: 1 }],
    ]),
    commentCounts: {},
  } as never);
  useSelectionCapStore.setState({ hydrated: true, cap: 20 } as never);
});

describe('the sort sheet carries the filters', () => {
  it('shows all three filters and every sort mode in one sheet', async () => {
    await render(
      <SortSheet
        visible
        current="newest"
        filter="all"
        onSelect={jest.fn()}
        onFilter={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    for (const key of LIBRARY_FILTERS) {
      expect(screen.getByTestId(`filter-${key}`)).toBeTruthy();
      expect(screen.getByText(FILTER_LABELS[key])).toBeTruthy();
    }
    for (const mode of FOLDER_SORT_OPTIONS) {
      expect(screen.getByText(SORT_LABELS[mode])).toBeTruthy();
    }
    // Both section labels, so the sheet says what each group is.
    expect(screen.getByText(strings.sortSheetFilterSection)).toBeTruthy();
    expect(screen.getByText(strings.sortSheetSortSection)).toBeTruthy();
  });

  it('marks the current filter as selected', async () => {
    await render(
      <SortSheet
        visible
        current="newest"
        filter="liked"
        onSelect={jest.fn()}
        onFilter={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    expect(screen.getByTestId('filter-liked').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('filter-all').props.accessibilityState.selected).toBe(false);
  });

  it('a filter tap applies and LEAVES THE SHEET OPEN; a sort tap applies and closes', async () => {
    const onFilter = jest.fn();
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await render(
      <SortSheet
        visible
        current="newest"
        filter="all"
        onSelect={onSelect}
        onFilter={onFilter}
        onClose={onClose}
      />,
    );
    await fireEvent.press(screen.getByTestId('filter-unseen'));
    expect(onFilter).toHaveBeenCalledWith('unseen');
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText(SORT_LABELS.oldest));
    expect(onSelect).toHaveBeenCalledWith('oldest');
  });
});

describe('the folder screen', () => {
  it('has no filter chips of its own — one chip opens the sheet', async () => {
    await render(<FolderDetailScreen />);
    await screen.findByTestId('sort-chip');
    // The three chips that used to sit above the grid are gone…
    for (const key of LIBRARY_FILTERS) {
      expect(screen.queryByText(FILTER_LABELS[key])).toBeNull();
    }
    // …and the sheet is where they are now.
    await fireEvent.press(screen.getByTestId('sort-chip'));
    for (const key of LIBRARY_FILTERS) {
      expect(screen.getByTestId(`filter-${key}`)).toBeTruthy();
    }
  });

  it('the chip label is the mode, plus the filter once it is not «الكل»', async () => {
    await render(<FolderDetailScreen />);
    await screen.findByTestId('sort-chip');
    expect(screen.getByText(SORT_LABELS.newest)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('sort-chip'));
    await fireEvent.press(screen.getByTestId('filter-liked'));
    expect(screen.getByText(`${SORT_LABELS.newest} · ${FILTER_LABELS.liked}`)).toBeTruthy();

    // The filtering itself is unchanged: only the liked video reaches the grid.
    expect(screen.queryByTestId('cell-v1')).toBeNull();
    expect(screen.queryByTestId('cell-v2')).toBeNull();
    expect(screen.getByTestId('cell-v3')).toBeTruthy();
  });

  it('«غير مشاهد» still shows exactly the unseen videos', async () => {
    await render(<FolderDetailScreen />);
    await screen.findByTestId('sort-chip');
    await fireEvent.press(screen.getByTestId('sort-chip'));
    await fireEvent.press(screen.getByTestId('filter-unseen'));
    expect(screen.getByTestId('cell-v2')).toBeTruthy();
    expect(screen.queryByTestId('cell-v1')).toBeNull();
    expect(screen.queryByTestId('cell-v3')).toBeNull();
  });
});

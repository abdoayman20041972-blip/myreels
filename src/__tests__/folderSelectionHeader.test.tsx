import { fireEvent, render, screen } from '@testing-library/react-native';
import FolderDetailScreen from '../app/folder/[id]';
import { useLibraryStore } from '../state/libraryStore';
import { useSelectionCapStore } from '../state/selectionCapStore';
import type { VideoRow } from '../data/types';
import { strings } from '../ui/strings.ar';
import { colors } from '../ui/theme';

/**
 * 8.2.0 — the SELECTION HEADER of the folder screen.
 *
 * He asked for the cap on the count line («١ محدد من ٢٠»), read from the real
 * selection-cap setting (Settings > المكتبة, 5 / 10 / 20 / 40 / 50), never a
 * hardcoded 20. The tests below render the screen, start a selection with a
 * long-press and read the header.
 */

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'f1' }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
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
jest.mock('../features/folders/VideoGrid', () => {
  const rn = jest.requireActual('react-native');
  return {
    // The real grid toggles the selection on a tap while a selection is
    // active; the stub does the same through the `selection` prop.
    VideoGrid: ({
      videos,
      onVideoLongPress,
      selection,
    }: {
      videos: { id: string }[];
      onVideoLongPress: (id: string) => void;
      selection: { onToggle: (id: string) => void } | null;
    }) => (
      <rn.View>
        {videos.map((v) => (
          <rn.Pressable
            key={v.id}
            testID={`cell-${v.id}`}
            onPress={() => selection?.onToggle(v.id)}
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

const mk = (id: string): VideoRow => ({ ...baseVideo, id, uri: `content://${id}` });

beforeEach(() => {
  useLibraryStore.setState({
    videos: new Map([
      ['v1', mk('v1')],
      ['v2', mk('v2')],
      ['v3', mk('v3')],
    ]),
    folders: new Map([
      ['f1', { id: 'f1', album_title: 'F1', display_name: 'أفلام', created_at: 1 }],
    ]),
    commentCounts: {},
  } as never);
  useSelectionCapStore.setState({ hydrated: true, cap: 20 } as never);
});

describe('the selection header shows the cap', () => {
  it('reads «١ محدد من ٢٠» — count WITH the cap, not the bare count', async () => {
    await render(<FolderDetailScreen />);
    await fireEvent(screen.getByTestId('cell-v1'), 'longPress');
    expect(screen.getByText('1 محدد من 20')).toBeTruthy();
    // The old bare «١ محدد» line is gone.
    expect(screen.queryByText(`1 ${strings.selectedCountLabel}`)).toBeNull();
  });

  it('reads the cap from the setting, not a hardcoded number', async () => {
    useSelectionCapStore.setState({ hydrated: true, cap: 5 } as never);
    await render(<FolderDetailScreen />);
    await fireEvent(screen.getByTestId('cell-v1'), 'longPress');
    expect(screen.getByText('1 محدد من 5')).toBeTruthy();
    expect(screen.queryByText('1 محدد من 20')).toBeNull();
  });

  it('follows a second selection in the same session', async () => {
    await render(<FolderDetailScreen />);
    await fireEvent(screen.getByTestId('cell-v1'), 'longPress');
    await fireEvent.press(screen.getByTestId('cell-v2'));
    expect(screen.getByText('2 محدد من 20')).toBeTruthy();
  });
});

describe('the selection header follows the theme', () => {
  it('«تحديد الكل» takes the theme text colour, not the on-accent black', async () => {
    await render(<FolderDetailScreen />);
    await fireEvent(screen.getByTestId('cell-v1'), 'longPress');
    const label = screen.getByText(strings.selectAll);
    const flat = Object.assign({}, ...[label.props.style].flat(Infinity).filter(Boolean));
    expect(flat.color).toBe(colors.text);
    // The old value was the "ink on the signature colour" black, which was
    // invisible on the dark page (the pill has no fill, only an accent border).
    expect(flat.color).not.toBe('#000000');
  });
});

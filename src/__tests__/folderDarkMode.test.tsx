import { fireEvent, render, screen } from '@testing-library/react-native';

/**
 * 8.2.0 — the DARK-MODE pass. His phone runs the dark theme, and three of the
 * labels in this release were painted with `accentInk()` (the fixed BLACK meant
 * for text ON the signature colour) while sitting on a NEUTRAL surface: in dark
 * mode they were black on near-black, i.e. invisible. «تحديد الكل» in the
 * selection header was the one he saw.
 *
 * This file forces the app's real theme module into dark (by handing it a
 * 'dark' theme-mode file) and then checks the two things that decide whether a
 * label reads: the colour the component actually uses, and the WCAG contrast of
 * that colour on the surface behind it.
 */

// The real module, with ONE substitution: the theme-mode file reads back
// 'dark', so the app's own theme.ts resolves the dark palette exactly as it
// does on his phone.
jest.mock('expo-file-system', () => {
  const actual = jest.requireActual('expo-file-system');
  class DarkFile {
    exists = true;
    open() {
      return {
        readBytesSync: () => Uint8Array.from([100, 97, 114, 107]), // 'dark'
        close: () => undefined,
      };
    }
    write() {
      // best effort, like the real one
    }
  }
  return { ...actual, File: DarkFile };
});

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

/* eslint-disable import/first */
import FolderDetailScreen from '../app/folder/[id]';
import { SortSheet } from '../features/folders/SortSheet';
import { useLibraryStore } from '../state/libraryStore';
import { useSelectionCapStore } from '../state/selectionCapStore';
import { colors, isDark } from '../ui/theme';
import { strings } from '../ui/strings.ar';
/* eslint-enable import/first */

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  const channel = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

/** WCAG contrast ratio between two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The colour a <Text> actually renders with, after flattening its styles. */
function colorOf(node: { props: { style?: unknown } }): string | undefined {
  const flat = Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));
  return (flat as { color?: string }).color;
}

const video = (id: string) => ({
  id,
  uri: `content://${id}`,
  filename: `${id}.mp4`,
  folder_id: 'f1',
  storage: 'gallery' as const,
  duration_ms: 1000,
  width: 1080,
  height: 1920,
  file_created_at: 1,
  file_modified_at: 1,
  added_to_library_at: 1,
  is_missing: 0 as const,
  is_hidden: 0 as const,
  is_private: 0 as const,
  watched_ms: 0,
  is_seen: 1 as const,
  seen_at: null,
  liked: 0 as const,
  liked_at: null,
  playback_rate: 1,
  playback_rate_custom: 0 as const,
  category: null,
  custom_name: null,
});

beforeEach(() => {
  useLibraryStore.setState({
    // Three videos, so «تحديد الكل» is the label on show (with one video the
    // whole folder is already selected and the pill reads «مسح التحديد»).
    videos: new Map([
      ['v1', video('v1')],
      ['v2', video('v2')],
      ['v3', video('v3')],
    ]),
    folders: new Map([['f1', { id: 'f1', album_title: 'F1', display_name: 'أفلام', created_at: 1 }]]),
    commentCounts: {},
  } as never);
  useSelectionCapStore.setState({ hydrated: true, cap: 20 } as never);
});

it('the app really is on the dark palette in this file', () => {
  expect(isDark).toBe(true);
  expect(colors.background).toBe('#0B0E15');
  expect(colors.text).toBe('#EEF1F8');
});

it('«تحديد الكل» is the light text colour on the dark page', async () => {
  await render(<FolderDetailScreen />);
  await fireEvent(screen.getByTestId('cell-v1'), 'longPress');
  const label = screen.getByText(strings.selectAll);
  expect(colorOf(label)).toBe(colors.text);
  expect(contrast(colorOf(label) ?? '#000000', colors.background)).toBeGreaterThan(4.5);
});

it('the selection header’s other labels read in dark mode too', async () => {
  await render(<FolderDetailScreen />);
  await fireEvent(screen.getByTestId('cell-v1'), 'longPress');
  const count = screen.getByText('1 محدد من 20');
  const folder = screen.getByText('أفلام');
  for (const node of [count, folder]) {
    expect(contrast(colorOf(node) ?? '#000000', colors.background)).toBeGreaterThan(4.5);
  }
});

it('every label in the filter + sort sheet is readable on its own surface', async () => {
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
  // Sheet title and the two section labels sit on the sheet's own surface.
  expect(contrast(colorOf(screen.getByText(strings.sortSheetTitle)) ?? '', colors.surface)).toBeGreaterThan(4.5);
  expect(
    contrast(colorOf(screen.getByText(strings.sortSheetFilterSection)) ?? '', colors.surface),
  ).toBeGreaterThan(4.5);
  // A filter chip (unselected) and a sort option sit on `elevated`.
  expect(
    contrast(colorOf(screen.getByText(strings.filterAll)) ?? '', colors.elevated),
  ).toBeGreaterThan(4.5);
  expect(
    contrast(colorOf(screen.getByText(strings.sortOldest)) ?? '', colors.elevated),
  ).toBeGreaterThan(4.5);
  // The SELECTED filter chip is an accent FILL: the ink token is right there.
  expect(
    contrast(colorOf(screen.getByText(strings.filterLiked)) ?? '', colors.accent),
  ).toBeGreaterThan(4.5);
});

import { fireEvent, render, screen } from '@testing-library/react-native';
import FolderDetailScreen from '../app/folder/[id]';
import { buildFolderGridOrder } from '../domain/folderGridOrder';
import { peekPendingFeedQueue, takePendingFeedQueue } from '../state/pendingQueue';
import { useLibraryStore } from '../state/libraryStore';
import { useSelectionCapStore } from '../state/selectionCapStore';
import type { VideoRow } from '../data/types';
import { strings } from '../ui/strings.ar';

/**
 * 8.2.1 — THE GRID HE DRAWS IS THE LIST THE PLAYER PLAYS.
 *
 * This renders the folder screen with the REAL VideoGrid (no stub), reads the
 * order the cells actually come out in, taps one of them, and compares that
 * with the queue staged for the feed. The library mixes gallery rows with
 * «خاص بالتطبيق» rows, which is exactly the case that used to disagree: the
 * grid draws the app-only rows last, behind a divider, while the screen used
 * to stage the flat sorted list.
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
jest.mock('../services/thumbnails', () => ({ getThumbnail: jest.fn(async () => null) }));

const base: VideoRow = {
  id: 'v0',
  uri: 'content://v0',
  filename: 'v0.mp4',
  folder_id: 'f1',
  storage: 'gallery',
  duration_ms: 10_000,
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

const gallery = (id: string, created: number): VideoRow => ({
  ...base,
  id,
  uri: `content://${id}`,
  filename: `${id}.mp4`,
  file_created_at: created,
});
const appOnly = (id: string, created: number): VideoRow => ({
  ...gallery(id, created),
  storage: 'private',
  is_private: 1,
  uri: `file://${id}.mp4`,
});

// Newest first: g3, g1, a4, g2, a5 — the app-only rows are NOT adjacent in the
// flat sorted list, so a flat queue would put them between the gallery rows.
const mixed: VideoRow[] = [
  gallery('g1', 100),
  gallery('g2', 200),
  gallery('g3', 300),
  appOnly('a4', 400),
  appOnly('a5', 500),
];

/** The ids in the order the real grid rendered them. */
function renderedCellOrder(): string[] {
  const ids: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') {
      return;
    }
    const el = node as { props?: Record<string, unknown>; children?: unknown };
    const testID = el.props?.testID;
    if (typeof testID === 'string' && testID.startsWith('video-cell-')) {
      ids.push(testID.slice('video-cell-'.length));
    }
    walk(el.children);
  };
  walk(screen.toJSON());
  return ids;
}

beforeEach(() => {
  // The staged queue is module state: drop anything a previous test staged.
  takePendingFeedQueue();
  useLibraryStore.setState({
    videos: new Map(mixed.map((v) => [v.id, v])),
    folders: new Map([
      ['f1', { id: 'f1', album_title: 'F1', display_name: 'أفلام', created_at: 1 }],
    ]),
    commentCounts: {},
  } as never);
  useSelectionCapStore.setState({ hydrated: true, cap: 20 } as never);
});

describe('the folder grid and the feed play the same order', () => {
  it('the cells render in buildFolderGridOrder order, app-only section last', async () => {
    await render(<FolderDetailScreen />);
    await screen.findByTestId('video-cell-g3');
    expect(renderedCellOrder()).toEqual(['g3', 'g2', 'g1', 'a5', 'a4']);
  });

  it('tapping a cell stages exactly the rendered order, starting at that cell', async () => {
    await render(<FolderDetailScreen />);
    await screen.findByTestId('video-cell-g2');
    const rendered = renderedCellOrder();
    expect(rendered).toEqual(buildFolderGridOrder(mixed, 'all', 'newest', {}).map((v) => v.id));

    await fireEvent.press(screen.getByTestId('video-cell-g2'));
    expect(peekPendingFeedQueue()?.ids).toEqual(rendered);
    // «g2» is the second cell he sees, so the player opens at index 1.
    expect(rendered.indexOf('g2')).toBe(1);
  });

  it('the play button stages the same order', async () => {
    await render(<FolderDetailScreen />);
    await screen.findByTestId('video-cell-g3');
    await fireEvent.press(screen.getByLabelText(strings.play));
    expect(peekPendingFeedQueue()?.ids).toEqual(renderedCellOrder());
  });

  it('a filter that matches nothing shows the FILTER empty state, not «empty folder»', async () => {
    // Everything watched: «غير مشاهد» can only be empty.
    await render(<FolderDetailScreen />);
    await screen.findByTestId('sort-chip');
    await fireEvent.press(screen.getByTestId('sort-chip'));
    await fireEvent.press(screen.getByTestId('filter-unseen'));

    expect(screen.getByText(strings.emptyFilterGrid)).toBeTruthy();
    expect(screen.queryByText(strings.emptyFolder)).toBeNull();

    // And the play button cannot stage the whole folder behind his back: it
    // stages the grid's list, which here is EMPTY.
    await fireEvent.press(screen.getByLabelText(strings.play));
    expect(peekPendingFeedQueue()?.ids).toEqual([]);
  });
});

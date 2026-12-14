import { render } from '@testing-library/react-native';
import { MoreSheet } from '../features/feed/MoreSheet';
import { FolderMetaSheet } from '../features/folders/FolderMetaSheet';
import { CreateFolderSheet } from '../features/folders/CreateFolderSheet';
import { useUserFoldersStore } from '../state/userFoldersStore';
import { useLibraryStore } from '../state/libraryStore';
import type { VideoRow } from '../data/types';

/**
 * 8.0.2 — every sheet that hosts a text field opts into the shared keyboard
 * lift (Sheet keyboardLift), so no field can sit under the keyboard.
 */
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({ __fakeDb: true })) }));
jest.mock('../services/permissions', () => ({ hasVideoPermission: jest.fn(async () => true) }));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
const mockSheetProps: {
  keyboardLift?: boolean;
  height?: unknown;
  inline?: boolean;
  measureGap?: boolean;
  scroll?: boolean;
}[] = [];
jest.mock('../ui/Sheet', () => ({
  Sheet: (p: {
    children: React.ReactNode;
    keyboardLift?: boolean;
    height?: unknown;
    inline?: boolean;
    measureGap?: boolean;
    scroll?: boolean;
  }) => {
    mockSheetProps.push({
      keyboardLift: p.keyboardLift,
      height: p.height,
      inline: p.inline,
      measureGap: p.measureGap,
      scroll: p.scroll,
    });
    return <>{p.children}</>;
  },
  SheetHandle: () => null,
}));
jest.mock('../ui/useAccent', () => ({ useAccent: () => '#FF3B5C', withAlpha: (hex: string) => hex }));
jest.mock('../ui/haptics', () => ({ hapticSuccess: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const galleryVideo: VideoRow = {
  id: 'v1',
  uri: 'file:///gallery/v1.mp4',
  filename: 'v1.mp4',
  folder_id: 'f1',
  storage: 'gallery',
  duration_ms: 12_000,
  width: 1080,
  height: 1920,
  file_created_at: 1,
  file_modified_at: 1,
  added_to_library_at: 1,
  is_missing: 0,
  is_hidden: 0,
  is_private: 0,
  watched_ms: 0,
  is_seen: 0,
  seen_at: null,
  liked: 0,
  liked_at: null,
  playback_rate: 1,
  playback_rate_custom: 0,
  custom_name: null,
  size_bytes: 1024,
  is_encrypted: 0,
} as VideoRow;


const noop = (): void => {};

describe('text-input sheets use the shared keyboard lift (tested by tests)', () => {
  beforeEach(() => {
    mockSheetProps.length = 0;
    useLibraryStore.setState({ hydrated: true, videos: new Map(), folders: new Map() } as never);
    useUserFoldersStore.setState({ hydrated: true, userFolders: [] } as never);
  });

  it('FolderMetaSheet (rename / new folder)', async () => {
    await render(
      <FolderMetaSheet visible title="t" initialName="" initialIcon="folder" submitLabel="ok" onSubmit={noop} onClose={noop} />,
    );
    expect(mockSheetProps[0]?.keyboardLift).toBe(true);
  });

  it('CreateFolderSheet name step', async () => {
    await render(<CreateFolderSheet visible preselectedIds={['a']} startAtNameStep onClose={noop} />);
    expect(mockSheetProps.some((p) => p.keyboardLift === true)).toBe(true);
  });

  // 8.2.0 — the name step is the sheet the rename fix covered: a Modal's
  // keyboard belongs to the main window, so the lift never saw it. It now
  // renders INLINE (no dialog window) with the panel-gap filler off and the
  // body scrollable, exactly like FolderMetaSheet.
  it('CreateFolderSheet name step is inline with the filler off', async () => {
    await render(<CreateFolderSheet visible preselectedIds={['a']} startAtNameStep onClose={noop} />);
    const nameStep = mockSheetProps.find((p) => p.keyboardLift === true);
    expect(nameStep?.inline).toBe(true);
    expect(nameStep?.measureGap).toBe(false);
    expect(nameStep?.scroll).toBe(true);
  });

  it('MoreSheet (rename field)', async () => {
    await render(
      <MoreSheet
        visible
        video={galleryVideo}
        folderName="f"
        onMarkUnseen={noop}
        onSpeed={noop}
        onToggleHidden={noop}
        onAddToFolder={noop}
        onMakeAppOnly={noop}
        onDelete={noop}
        onExportToGallery={noop}
        onRename={noop}
        onClose={noop}
      />,
    );
    expect(mockSheetProps[0]?.keyboardLift).toBe(true);
  });
});

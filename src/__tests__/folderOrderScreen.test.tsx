import { act, fireEvent, render, screen } from '@testing-library/react-native';
import FolderOrderScreen from '../app/settings/folders';
import { useUserFoldersStore } from '../state/userFoldersStore';
import { useLibraryStore } from '../state/libraryStore';
import { useFolderOverridesStore } from '../state/folderOverridesStore';
import { useDecoyStore } from '../state/decoyStore';
import { useUiStore } from '../state/uiStore';
import { strings } from '../ui/strings.ar';

/** 8.0.4: the folder order screen (tested by tests; the look needs his device). */
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
const mockDeleteEmptyFolder = jest.fn(async (_db: unknown, _id: string) => true);
let mockRowCounts: Record<string, number> = {};
jest.mock('../data/foldersRepo', () => ({
  countVideoRowsPerFolder: jest.fn(async () => mockRowCounts),
  deleteEmptyFolder: (db: unknown, id: string) => mockDeleteEmptyFolder(db, id),
}));
jest.mock('../ui/appDialog', () => ({ appAlert: jest.fn() }));
import { appAlert } from '../ui/appDialog';
jest.mock('../ui/IconChip', () => ({ IconChip: () => null }));
jest.mock('react-native-keyboard-controller', () => {
  const { View } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (p: { children: React.ReactNode }) => <View>{p.children}</View>,
    KeyboardEvents: { addListener: () => ({ remove: () => {} }) },
  };
});
const mockMove = jest.fn(async () => true);
const mockRename = jest.fn(async () => true);
const mockIcon = jest.fn(async () => true);

const mk = (id: string, name: string) => ({ id, name, icon: 'folder' as const, createdAt: 1, videoIds: [] as string[] });

beforeEach(() => {
  mockDeleteEmptyFolder.mockReset().mockResolvedValue(true);
  mockRowCounts = {};
  (appAlert as jest.Mock).mockClear();
  mockMove.mockReset().mockResolvedValue(true);
  mockRename.mockReset().mockResolvedValue(true);
  mockIcon.mockReset().mockResolvedValue(true);
  mockRename.mockClear();
  mockIcon.mockClear();
  useDecoyStore.setState({ active: false } as never);
  useUiStore.setState({ showToast: jest.fn() } as never);
  useUserFoldersStore.setState({
    hydrated: true,
    userFolders: [mk('uf_a', 'أفلام'), mk('uf_b', 'Gym'), mk('uf_c', 'ألعاب'), mk('ufd_x', 'decoy')],
    moveUserFolder: mockMove,
    renameUserFolder: mockRename,
    setUserFolderIcon: mockIcon,
  } as never);
});

describe('folder order screen', () => {
  it('lists only this session folders in order (the decoy folder is not shown)', async () => {
    await render(<FolderOrderScreen />);
    expect(screen.getByTestId('folder-row-uf_a')).toBeTruthy();
    expect(screen.queryByTestId('folder-row-ufd_x')).toBeNull();
  });

  it('the visible down arrow calls the store with the folder id', async () => {
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('folder-down-uf_b'));
    expect(mockMove).toHaveBeenCalledWith('uf_b', 'down');
  });

  it('the up arrow is disabled on the first row and down on the last', async () => {
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('folder-up-uf_a'));
    expect(mockMove).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('folder-down-uf_a'));
    expect(mockMove).toHaveBeenCalledWith('uf_a', 'down');
    await fireEvent.press(screen.getByTestId('folder-down-uf_c'));
    expect(mockMove).toHaveBeenCalledTimes(1);
  });

  it('every row shows up, down and a pencil', async () => {
    await render(<FolderOrderScreen />);
    for (const id of ['uf_a', 'uf_b', 'uf_c']) {
      expect(screen.getByTestId(`folder-up-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`folder-down-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`folder-rename-${id}`)).toBeTruthy();
    }
  });

  it('rename goes through the existing store actions; a duplicate name is refused with a toast', async () => {
    const toast = jest.fn();
    useUiStore.setState({ showToast: toast } as never);
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('folder-rename-uf_a'));
    const input = screen.getByPlaceholderText(strings.createFolderNamePlaceholder);
    await fireEvent.changeText(input, 'gym');
    await fireEvent.press(screen.getByLabelText(strings.confirm));
    expect(toast).toHaveBeenCalledWith(strings.folderNameTaken);
    expect(mockRename).not.toHaveBeenCalled();
    await fireEvent.changeText(input, 'جديد');
    await fireEvent.press(screen.getByLabelText(strings.confirm));
    await act(async () => {});
    expect(mockRename).toHaveBeenCalledWith('uf_a', 'جديد');
  });

  it('a failed move shows the failure toast', async () => {
    const toast = jest.fn();
    useUiStore.setState({ showToast: toast } as never);
    mockMove.mockResolvedValue(false);
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('folder-down-uf_b'));
    await act(async () => {});
    expect(toast).toHaveBeenCalledWith(strings.folderSaveFailed);
  });

  async function submitRename(name: string) {
    await fireEvent.press(screen.getByTestId('folder-rename-uf_a'));
    await fireEvent.changeText(screen.getByPlaceholderText(strings.createFolderNamePlaceholder), name);
    await fireEvent.press(screen.getByLabelText(strings.confirm));
    await act(async () => {});
  }

  it('a failing rename or icon write shows the failure toast, never the success one', async () => {
    const toast = jest.fn();
    useUiStore.setState({ showToast: toast } as never);
    mockRename.mockResolvedValue(false);
    await render(<FolderOrderScreen />);
    await submitRename('جديد');
    expect(toast).toHaveBeenCalledWith(strings.folderSaveFailed);
    expect(toast).not.toHaveBeenCalledWith(strings.folderRenamedToast);
  });

  it('a failing icon write also shows the failure toast', async () => {
    const toast = jest.fn();
    useUiStore.setState({ showToast: toast } as never);
    mockIcon.mockResolvedValue(false);
    await render(<FolderOrderScreen />);
    await submitRename('جديد');
    expect(toast).toHaveBeenCalledWith(strings.folderSaveFailed);
  });

  it('an unchanged name is allowed even when two folders already share it (icon-only edit)', async () => {
    const toast = jest.fn();
    useUiStore.setState({ showToast: toast } as never);
    useUserFoldersStore.setState({
      userFolders: [mk('uf_a', 'Same'), mk('uf_b', 'same')],
    } as never);
    await render(<FolderOrderScreen />);
    await submitRename('Same');
    expect(toast).not.toHaveBeenCalledWith(strings.folderNameTaken);
    expect(mockIcon).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(strings.folderRenamedToast);
  });

  it('empty state', async () => {
    useUserFoldersStore.setState({ userFolders: [] } as never);
    await render(<FolderOrderScreen />);
    expect(screen.getByText(strings.folderOrderEmpty)).toBeTruthy();
  });
});

describe('device folders that share a label', () => {
  const deviceFolder = (id: string, title: string, display: string) => ({
    id,
    album_title: title,
    display_name: display,
    created_at: 1,
  });

  beforeEach(() => {
    // WhatsApp and Telegram each keep several albums; the alias table labels
    // every one of them the same, which is what the user saw as duplicates.
    useLibraryStore.setState({
      folders: new Map([
        ['wa-v', deviceFolder('wa-v', 'WhatsApp Video', 'واتساب')],
        ['wa-i', deviceFolder('wa-i', 'WhatsApp Images', 'واتساب')],
        ['tg', deviceFolder('tg', 'Telegram', 'تليجرام')],
        ['cam', deviceFolder('cam', 'Camera', 'الكاميرا')],
      ]),
      videos: new Map(),
    } as never);
  });

  it('tells two same-named folders apart by their album title', async () => {
    await render(<FolderOrderScreen />);
    expect(screen.getByText('واتساب · WhatsApp Video')).toBeTruthy();
    expect(screen.getByText('واتساب · WhatsApp Images')).toBeTruthy();
  });

  it('leaves a folder with a unique name exactly as it was', async () => {
    await render(<FolderOrderScreen />);
    expect(screen.getByText('الكاميرا')).toBeTruthy();
  });

  it('keeps both rows reachable by their own id', async () => {
    // They own no video in this fixture, so they sit in the empty section.
    await render(<FolderOrderScreen />);
    expect(screen.getByTestId('device-empty-row-wa-v')).toBeTruthy();
    expect(screen.getByTestId('device-empty-row-wa-i')).toBeTruthy();
  });
});

describe('albums with no visible videos', () => {
  const deviceFolder = (id: string, title: string, display: string) => ({
    id,
    album_title: title,
    display_name: display,
    created_at: 1,
  });

  const video = (id: string, folderId: string) => ({
    id,
    uri: `file:///x/${id}.mp4`,
    filename: `${id}.mp4`,
    folder_id: folderId,
    duration_ms: 1000,
    width: 720,
    height: 1280,
    size_bytes: 1000,
    created_at: 1,
    file_modified_at: 1,
    is_seen: 0,
    is_hidden: 0,
    is_liked: 0,
    is_encrypted: 0,
    is_missing: 0,
    storage: 'gallery',
  });

  beforeEach(() => {
    useLibraryStore.setState({
      folders: new Map([
        ['live', deviceFolder('live', 'Camera', 'الكاميرا')],
        ['stale', deviceFolder('stale', 'OldAlbum', 'مجلد قديم')],
      ]),
      videos: new Map([['v1', video('v1', 'live')]]),
    } as never);
  });

  it('moves a folder with no visible videos into its own section', async () => {
    await render(<FolderOrderScreen />);
    expect(screen.getByText(strings.deviceFoldersEmptySection)).toBeTruthy();
    expect(screen.getByText(strings.deviceFoldersEmptyNote)).toBeTruthy();
    // It owns no video at all, so it is listed here with a delete action.
    expect(screen.getByTestId('device-empty-row-stale')).toBeTruthy();
    expect(screen.getByTestId('device-empty-delete-stale')).toBeTruthy();
    // The populated section keeps the album that owns a video.
    expect(screen.getByTestId('device-folder-row-live')).toBeTruthy();
  });

  it('does not show the empty section when every album owns a video', async () => {
    useLibraryStore.setState({
      videos: new Map([
        ['v1', video('v1', 'live')],
        ['v2', video('v2', 'stale')],
      ]),
    } as never);
    await render(<FolderOrderScreen />);
    expect(screen.queryByText(strings.deviceFoldersEmptySection)).toBeNull();
  });

  it('keeps a custom name the user gave an empty album', async () => {
    useFolderOverridesStore.setState({ names: { stale: 'اسمي' }, order: [] } as never);
    await render(<FolderOrderScreen />);
    expect(screen.getByText('اسمي')).toBeTruthy();
    useFolderOverridesStore.setState({ names: {}, order: [] } as never);
  });

  it('opens the rename sheet with the folder own name, never the disambiguating label', async () => {
    // Two WhatsApp albums the alias table labels identically: the list has to
    // tell them apart, but the SAVED name must stay what the folder is called.
    useLibraryStore.setState({
      folders: new Map([
        ['alb_a', { id: 'alb_a', display_name: 'WhatsApp Video', album_title: 'Camera' }],
        ['alb_b', { id: 'alb_b', display_name: 'WhatsApp Video', album_title: 'Downloads' }],
      ]),
      videos: new Map([
        ['v1', video('v1', 'alb_a')],
        ['v2', video('v2', 'alb_b')],
      ]),
    } as never);
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('device-folder-rename-alb_a'));
    const input = screen.getByPlaceholderText(strings.createFolderNamePlaceholder);
    expect(input.props.value).toBe('WhatsApp Video');
    // Confirming without touching the name must not save the qualifier.
    await fireEvent.press(screen.getByLabelText(strings.confirm));
    await act(async () => {});
    const { useFolderOverridesStore } = jest.requireActual('../state/folderOverridesStore');
    expect(useFolderOverridesStore.getState().names.alb_a ?? 'WhatsApp Video').toBe('WhatsApp Video');
  });

  it('a custom name is what the rename sheet shows', async () => {
    useLibraryStore.setState({
      folders: new Map([['alb_c', { id: 'alb_c', display_name: 'WhatsApp Video', album_title: 'Camera' }]]),
      videos: new Map([['v1', video('v1', 'alb_c')]]),
    } as never);
    useFolderOverridesStore.setState({ names: { alb_c: 'مقاطع مهمة' } } as never);
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('device-folder-rename-alb_c'));
    expect(screen.getByPlaceholderText(strings.createFolderNamePlaceholder).props.value).toBe(
      'مقاطع مهمة',
    );
  });
});

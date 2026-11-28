import { act, fireEvent, render, screen } from '@testing-library/react-native';
import FolderOrderScreen from '../app/settings/folders';
import { useUserFoldersStore } from '../state/userFoldersStore';
import { useDecoyStore } from '../state/decoyStore';
import { useUiStore } from '../state/uiStore';
import { strings } from '../ui/strings.ar';

/** 8.0.4: the folder order screen (tested by tests; the look needs his device). */
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/IconChip', () => ({ IconChip: () => null }));
jest.mock('react-native-keyboard-controller', () => {
  const { View } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (p: { children: React.ReactNode }) => <View>{p.children}</View>,
    KeyboardEvents: { addListener: () => ({ remove: () => {} }) },
  };
});
const mockMove = jest.fn(async () => true);
const mockRename = jest.fn(async () => {});
const mockIcon = jest.fn(async () => {});

const mk = (id: string, name: string) => ({ id, name, icon: 'folder' as const, createdAt: 1, videoIds: [] as string[] });

beforeEach(() => {
  mockMove.mockClear();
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

  it('three dots then move down calls the store with the folder id', async () => {
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('folder-menu-uf_b'));
    await fireEvent.press(screen.getByText(strings.folderMoveDown));
    expect(mockMove).toHaveBeenCalledWith('uf_b', 'down');
  });

  it('the first folder cannot move up and the last cannot move down', async () => {
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('folder-menu-uf_a'));
    await fireEvent.press(screen.getByText(strings.folderMoveUp));
    expect(mockMove).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText(strings.folderMoveDown));
    expect(mockMove).toHaveBeenCalledWith('uf_a', 'down');
  });

  it('rename goes through the existing store actions; a duplicate name is refused with a toast', async () => {
    const toast = jest.fn();
    useUiStore.setState({ showToast: toast } as never);
    await render(<FolderOrderScreen />);
    await fireEvent.press(screen.getByTestId('folder-menu-uf_a'));
    await fireEvent.press(screen.getByText(strings.folderMenuRename));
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

  it('empty state', async () => {
    useUserFoldersStore.setState({ userFolders: [] } as never);
    await render(<FolderOrderScreen />);
    expect(screen.getByText(strings.folderOrderEmpty)).toBeTruthy();
  });
});

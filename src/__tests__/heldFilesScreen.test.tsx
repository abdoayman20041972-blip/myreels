import { render, fireEvent, act, cleanup } from '@testing-library/react-native';
import { useEffect as mockUseEffect } from 'react';
import { strings } from '../ui/strings.ar';

const mockAlert = jest.fn();
const mockDelete = jest.fn();
let mockList: unknown[] = [];
let mockDecoy = false;
jest.mock('../ui/appDialog', () => ({ appAlert: (...a: unknown[]) => mockAlert(...a) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn() }),
  useFocusEffect: (cb: () => void) => {
    mockUseEffect(cb, [cb]);
  },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
jest.mock('../state/decoyStore', () => ({
  isDecoySession: () => mockDecoy,
  useDecoyStore: (sel: (st: { active: boolean }) => unknown) => sel({ active: mockDecoy }),
}));
jest.mock('../state/uiStore', () => ({
  useUiStore: (sel: (s: unknown) => unknown) => sel({ showToast: jest.fn() }),
}));
jest.mock('../services/originalHold', () => ({
  listHeldForReview: jest.fn(async () => mockList),
  deleteHeldForReview: (...a: unknown[]) => mockDelete(...a),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));

import HeldFilesScreen from '../app/held-files';

const entry = (uri: string, state: string, name: string) => ({
  uri,
  videoId: uri,
  filename: name,
  heldAt: Date.now(),
  sizeBytes: 2048,
  state,
  videoName: name,
});

const confirmDelete = async (
  buttons: { text: string; onPress?: () => void }[],
): Promise<void> => {
  buttons.find((b) => b.text === strings.heldDelete)?.onPress?.();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
};

afterEach(async () => {
  await cleanup();
});

beforeEach(() => {
  mockAlert.mockClear();
  mockDelete.mockReset();
  mockDelete.mockResolvedValue('deleted');
  mockDecoy = false;
  mockList = [
    entry('u-replaced', 'replaced', 'Replaced clip'),
    entry('u-trash', 'in-trash', 'Trashed clip'),
    entry('u-only', 'only-copy', 'Lost clip'),
    entry('u-orphan', 'no-video', 'Orphan clip'),
  ];
});

describe('HeldFilesScreen', () => {
  it('lists every held file, offers delete only for replaced and no-video', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {});
    expect(screen.getByText('Replaced clip')).toBeTruthy();
    expect(screen.getByText('Trashed clip')).toBeTruthy();
    expect(screen.getAllByLabelText(strings.heldDelete)).toHaveLength(2);
  });

  it('nothing is deleted by opening the screen or by tapping delete: a confirmation comes first', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {});
    expect(mockDelete).not.toHaveBeenCalled();
    await fireEvent.press(screen.getAllByLabelText(strings.heldDelete)[0]);
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteTitle);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('confirming deletes that one file without the strong flag', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {});
    await fireEvent.press(screen.getAllByLabelText(strings.heldDelete)[0]);
    const buttons = mockAlert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await confirmDelete(buttons);
    expect(mockDelete).toHaveBeenCalledWith('u-replaced', { confirmedNoVideo: false });
  });

  it('a file with no video asks the stronger question and passes the explicit flag', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {});
    await fireEvent.press(screen.getAllByLabelText(strings.heldDelete)[1]);
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteNoVideoTitle);
    const buttons = mockAlert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await confirmDelete(buttons);
    expect(mockDelete).toHaveBeenCalledWith('u-orphan', { confirmedNoVideo: true });
  });

  it('"delete the confirmed ones" covers ONLY replaced files and asks first', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {});
    await fireEvent.press(screen.getByLabelText(strings.heldDeleteAllSafe(1)));
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteAllTitle);
    expect(mockDelete).not.toHaveBeenCalled();
    const buttons = mockAlert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await confirmDelete(buttons);
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledWith('u-replaced');
  });

  it('a decoy session sees an empty screen and never lists the real files', async () => {
    mockDecoy = true;
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {});
    expect(screen.queryByText('Replaced clip')).toBeNull();
    expect(screen.getByText(strings.heldFilesEmpty)).toBeTruthy();
  });
});

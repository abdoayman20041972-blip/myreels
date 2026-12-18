import { render, fireEvent, act, cleanup } from '@testing-library/react-native';
import { useEffect as mockUseEffect } from 'react';
import { strings } from '../ui/strings.ar';

const mockAlert = jest.fn();
const mockDelete = jest.fn();
const mockInspect = jest.fn();
let mockList: unknown[] = [];
let mockFailed = false;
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
  listHeldForReview: jest.fn(async () => ({ items: mockList, failed: mockFailed })),
  inspectHeldFile: (...a: unknown[]) => mockInspect(...a),
  deleteHeldFile: (...a: unknown[]) => mockDelete(...a),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));

import HeldFilesScreen from '../app/held-files';

const entry = (uri: string, state: string, name: string, sizeBytes = 2048) => ({
  uri,
  videoId: uri,
  filename: name,
  heldAt: Date.now(),
  sizeBytes,
  state,
  videoName: name,
});

const pressDelete = async (label = strings.heldDelete): Promise<void> => {
  await act(async () => {
    fireEvent.press(await Promise.resolve(require('@testing-library/react-native').screen.getAllByLabelText(label)[0]));
  });
  await act(async () => {});
};

const confirmAlert = async (index = 0): Promise<void> => {
  const buttons = mockAlert.mock.calls[index][2] as { text: string; onPress?: () => void }[];
  await act(async () => {
    buttons.find((b) => b.text === strings.heldDelete)?.onPress?.();
  });
  await act(async () => {});
};

beforeEach(() => {
  mockAlert.mockReset();
  mockDelete.mockReset().mockResolvedValue({ ok: true, bytes: 2048, proof: 'identical' });
  mockInspect.mockReset().mockResolvedValue({ proof: 'identical', detail: 'identical', otherCopyBytes: 2048 });
  mockDecoy = false;
  mockFailed = false;
  mockList = [
    entry('file:///hold/a', 'replaced', 'Replaced clip'),
    entry('file:///hold/b', 'no-video', 'Orphan clip'),
    entry('file:///hold/c', 'in-trash', 'Trashed clip'),
  ];
});

afterEach(async () => {
  await cleanup();
});

describe('HeldFilesScreen', () => {
  it('lists every held file and offers a delete on each row', async () => {
    const screen = await render(<HeldFilesScreen />);
    expect(screen.getByText('Replaced clip')).toBeTruthy();
    expect(screen.getByText('Trashed clip')).toBeTruthy();
    expect(screen.getAllByLabelText(strings.heldDelete)).toHaveLength(3);
  });

  it('shows the real file name on every row, not only the kind', async () => {
    const screen = await render(<HeldFilesScreen />);
    expect(screen.getByText(strings.heldRowFile('Replaced clip'))).toBeTruthy();
    expect(screen.getByText(strings.heldRowFile('Orphan clip'))).toBeTruthy();
  });

  it('shows the numbers summary for the two groups', async () => {
    const screen = await render(<HeldFilesScreen />);
    expect(screen.getByTestId('held-summary-eligible').props.children).toBe(
      strings.heldSummaryEligible(1, '2 KB'),
    );
    expect(screen.getByTestId('held-summary-orphan').props.children).toBe(
      strings.heldSummaryOrphan(1, '2 KB'),
    );
  });

  it('a failed read says so instead of showing an empty folder', async () => {
    mockFailed = true;
    mockList = [];
    const screen = await render(<HeldFilesScreen />);
    expect(screen.getByText(strings.heldLoadFailed)).toBeTruthy();
    expect(screen.queryByText(strings.heldFilesEmpty)).toBeNull();
  });

  it('nothing is deleted by opening the screen; the confirmation carries the proof', async () => {
    await render(<HeldFilesScreen />);
    expect(mockDelete).not.toHaveBeenCalled();
    await pressDelete();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteAnywayTitle);
    expect(mockAlert.mock.calls[0][1]).toContain(strings.heldProofIdentical);
  });

  it('the confirmation names the state, so the delete is never blind', async () => {
    await render(<HeldFilesScreen />);
    await pressDelete();
    expect(mockAlert.mock.calls[0][1]).toContain(strings.heldStateReplaced);
  });

  it('a file with no other copy still deletes, after the stronger warning', async () => {
    mockInspect.mockResolvedValue({ proof: 'no-other-copy', detail: 'no-other-copy', otherCopyBytes: null });
    await render(<HeldFilesScreen />);
    await pressDelete();
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteNoVideoTitle);
    expect(mockAlert.mock.calls[0][1]).toContain(strings.heldProofNone);
    await confirmAlert();
    expect(mockDelete).toHaveBeenCalledWith('file:///hold/a');
  });

  it('a proof that DIFFERS is a warning, not a block', async () => {
    mockInspect.mockResolvedValue({ proof: 'differs', detail: 'size differs', otherCopyBytes: 100 });
    await render(<HeldFilesScreen />);
    await pressDelete();
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteNoVideoTitle);
    expect(mockAlert.mock.calls[0][1]).toContain(strings.heldProofDiffers);
    await confirmAlert();
    expect(mockDelete).toHaveBeenCalled();
  });

  it('the bulk run covers the files with a row and asks first', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.heldDeleteAllSafe(1)));
    });
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteAllTitle);
    expect(mockAlert.mock.calls[0][1]).toContain('مهما كانت النتيجة');
    await confirmAlert();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledWith('file:///hold/a');
  });

  it('8.3.6 — the files with no library video get their own bulk run', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.heldDeleteAllOrphans(1)));
    });
    expect(mockAlert.mock.calls[0][0]).toBe(strings.heldDeleteAllOrphansTitle);
    expect(mockAlert.mock.calls[0][1]).toContain('نهائي');
    await confirmAlert();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledWith('file:///hold/b');
  });

  it('the bulk run records a short log of what was deleted', async () => {
    const screen = await render(<HeldFilesScreen />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.heldDeleteAllSafe(1)));
    });
    await confirmAlert();
    expect(screen.getByTestId('held-log-line').props.children).toBe(
      strings.heldLogLine(1, '2 KB'),
    );
    expect(screen.getByTestId('held-log-proofs').props.children).toBe(
      strings.heldLogProofs(1, 0, 0, 0),
    );
  });

  it('a decoy session sees an empty screen and never lists the real files', async () => {
    mockDecoy = true;
    const screen = await render(<HeldFilesScreen />);
    expect(screen.getByText(strings.heldFilesEmpty)).toBeTruthy();
    expect(screen.queryByText('Replaced clip')).toBeNull();
  });
});

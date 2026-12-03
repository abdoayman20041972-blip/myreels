import { act, fireEvent, render, screen } from '@testing-library/react-native';
import DuplicatesScreen from '../app/settings/duplicates';
import { useLibraryStore } from '../state/libraryStore';
import { strings } from '../ui/strings.ar';
import type { VideoRow } from '../data/types';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../services/videoDelete', () => ({
  deleteVideosFromDevice: jest.fn(),
  deleteVideosCounted: jest.fn(),
}));
const mkRow = (id: string): VideoRow =>
  ({ id, folder_id: 'f1', filename: `${id}.mp4`, custom_name: null, size_bytes: 10, duration_ms: 5, file_created_at: 1, added_to_library_at: 1 }) as unknown as VideoRow;
jest.mock('../services/duplicateScan', () => ({
  startDuplicateScan: (_p: unknown, done: (g: unknown[], c: boolean) => void) => {
    setTimeout(() => done([{ key: 'k', keepId: 'a', videos: [mkRow('a'), mkRow('b')] }], false), 0);
    return { cancel: jest.fn() };
  },
}));

describe('duplicates: tap a video to open it', () => {
  it('opens the video in the feed and does not change the keep choice', async () => {
    useLibraryStore.setState({ folders: new Map() } as never);
    await render(<DuplicatesScreen />);
    await fireEvent.press(screen.getByText(strings.dupStart));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    await fireEvent.press(screen.getByLabelText('b'));
    expect(mockPush).toHaveBeenCalledWith('/feed/f1?startVideoId=b');
    // keep choice untouched: "a" still kept, "b" still marked for deletion
    expect(screen.getAllByText(new RegExp(strings.dupWillDelete))).toHaveLength(1);
  });
});

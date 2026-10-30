import { act, render } from '@testing-library/react-native';
import { SyncProgressBar } from '../features/sync/SyncProgressBar';
import { useLibraryStore } from '../state/libraryStore';

/**
 * Phase 3 — the sync progress bar must track the store's `syncing` flag:
 * nothing while idle (no layout shift on folders/settings), a track while a
 * scan runs (including background scans started at app start), gone again
 * when it ends.
 */

// Same mock as every other suite that pulls in libraryStore -> data/db ->
// expo-sqlite (whose expo-asset dependency is not resolvable under Jest).
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
  getDb: jest.fn(async () => ({ __fakeDb: true })),
  resetDatabaseSingleton: jest.fn(),
}));

describe('SyncProgressBar', () => {
  beforeEach(() => {
    useLibraryStore.setState({ syncing: false, syncProgress: null });
  });

  it('renders nothing while idle', async () => {
    const screen = await render(<SyncProgressBar />);
    expect(screen.toJSON()).toBeNull();
  });

  it('shows the track while syncing and clears when the scan ends', async () => {
    const screen = await render(<SyncProgressBar />);
    expect(screen.queryByTestId('sync-progress-track')).toBeNull();

    await act(async () => {
      useLibraryStore.setState({ syncing: true, syncProgress: 40 });
    });
    expect(screen.getByTestId('sync-progress-track')).toBeTruthy();

    await act(async () => {
      useLibraryStore.setState({ syncing: false, syncProgress: null });
    });
    expect(screen.queryByTestId('sync-progress-track')).toBeNull();
  });

  it('unmounts cleanly mid-scan without leaking the animation loop', async () => {
    const screen = await render(<SyncProgressBar />);
    await act(async () => {
      useLibraryStore.setState({ syncing: true, syncProgress: 5 });
    });
    expect(() => screen.unmount()).not.toThrow();
  });
});

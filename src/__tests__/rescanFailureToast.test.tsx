import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { LibraryGroup } from '../features/settings/groups/LibraryGroup';
import { syncLibrary } from '../services/mediaSync';
import { useUiStore } from '../state/uiStore';
import { useSettingsStore } from '../state/settingsStore';
import { useLibraryStore } from '../state/libraryStore';
import { strings } from '../ui/strings.ar';

/**
 * Component regression for F18: the rescan button used to show
 * "تم فحص المكتبة" unconditionally — even when the scan had just failed
 * silently (0 videos + "آخر فحص: لم يتم بعد" on the device). After the fix a
 * failed scan must surface "تعذّر فحص المكتبة (<real error>)" instead.
 *
 * v3.0: the rescan row lives in the المكتبة settings sub-page now
 * (LibraryGroup) — the main settings tab is just a groups index.
 */

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0' } },
}));

// The redesigned settings screen renders vector icons; mock the icon module
// (same pattern as feedScreen.test.tsx) so expo-font/expo-asset never load.
jest.mock('../ui/Icon', () => ({
  Icon: () => null,
}));

jest.mock('../data/db', () => ({
  // getFirstAsync: the v2.2 settings screen reads the last daily-delete date.
  openDatabase: jest.fn(async () => ({ __fakeDb: true, getFirstAsync: jest.fn(async () => undefined) })),
  getDb: jest.fn(async () => ({ __fakeDb: true, getFirstAsync: jest.fn(async () => undefined) })),
  resetDatabaseSingleton: jest.fn(),
}));

jest.mock('../services/mediaSync', () => ({
  syncLibrary: jest.fn(),
}));

describe('settings rescan feedback (F18 regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      hydrated: true,
      muted: false,
      permission: { granted: true, limited: false, canAskAgain: true, checkedAt: 1 },
    });
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(),
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
    useUiStore.setState({ toast: null });
  });

  it('shows the failure toast with the real error when the scan fails', async () => {
    (syncLibrary as jest.Mock).mockResolvedValue({
      status: 'failed',
      error: new Error('Missing MEDIA_LIBRARY permissions.'),
    });

    const screen = await render(<LibraryGroup />);
    fireEvent.press(screen.getByText(strings.rescan));

    await waitFor(() => {
      const message = useUiStore.getState().toast?.message ?? '';
      expect(message).toContain(strings.syncFailedToast);
      expect(message).toContain('Missing MEDIA_LIBRARY permissions.');
    });
    expect(useUiStore.getState().toast?.message).not.toContain(strings.rescanDoneToast);
  });

  it('still shows the success toast when the scan succeeds', async () => {
    (syncLibrary as jest.Mock).mockResolvedValue({
      status: 'ok',
      result: { added: 3, updated: 0, missing: 0, relinked: 0 },
    });

    const screen = await render(<LibraryGroup />);
    fireEvent.press(screen.getByText(strings.rescan));

    await waitFor(() => {
      expect(useUiStore.getState().toast?.message).toBe(strings.rescanDoneToast);
    });
  });
});

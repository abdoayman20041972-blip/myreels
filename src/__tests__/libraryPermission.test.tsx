import type { TestInstance } from 'test-renderer';
import { fireEvent, render } from '@testing-library/react-native';
import { LibraryGroup } from '../features/settings/groups/LibraryGroup';
import { readVideoPermission, openSystemSettings } from '../services/permissions';
import { useSettingsStore } from '../state/settingsStore';
import { useLibraryStore } from '../state/libraryStore';
import { strings } from '../ui/strings.ar';

/**
 * S-09 acceptance pack — the library permission block's three states:
 *
 * - DENIED: status + «إصلاح الوصول» + «فتح إعدادات النظام» (unchanged).
 * - LIMITED (Android 14+ partial grant, granted: true + limited: true):
 *   used to show NO fix rows at all — they keyed on !granted only. Now
 *   «توسيع التحديد» (re-requests via the system photo picker) and «فتح
 *   إعدادات النظام» appear.
 * - GRANTED IN FULL: the status row closes the card with `last`, so the
 *   dangling divider under the card's final row is gone.
 */

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '6.10.1', android: { versionCode: 29 } } },
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({
    __fakeDb: true,
    getFirstAsync: jest.fn(async () => undefined),
  })),
}));

jest.mock('../services/mediaSync', () => ({
  syncLibrary: jest.fn(),
}));

jest.mock('../services/permissions', () => ({
  readVideoPermission: jest.fn(),
  openSystemSettings: jest.fn(),
}));

/** Whatever host elements follow `row` INSIDE its own SettingRow wrapper —
 *  the trailing divider renders there exactly when the row is NOT `last`. */
const elementsAfter = (row: TestInstance): TestInstance[] => {
  const siblings = row.parent!.children.filter(
    (node): node is TestInstance => typeof node !== 'string',
  );
  return siblings.slice(siblings.indexOf(row) + 1);
};

describe('LibraryGroup permission block (S-09)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(),
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
  });

  it('LIMITED grant: shows «توسيع التحديد» and «فتح إعدادات النظام»', async () => {
    useSettingsStore.setState({
      hydrated: true,
      permission: { granted: true, limited: true, canAskAgain: true, checkedAt: 1 },
    });
    const screen = await render(<LibraryGroup />);

    expect(screen.getByText(strings.permissionLimited)).toBeTruthy();
    expect(screen.getByText(strings.expandAccess)).toBeTruthy();
    expect(screen.getByText(strings.openSettings)).toBeTruthy();
    // The pre-existing «إصلاح الوصول» label must NOT show in the limited case.
    expect(screen.queryByText(strings.fixPermission)).toBeNull();
  });

  it('FULL grant: no fix rows, and the status row closes the card (no dangling divider)', async () => {
    useSettingsStore.setState({
      hydrated: true,
      permission: { granted: true, limited: false, canAskAgain: true, checkedAt: 1 },
    });
    const screen = await render(<LibraryGroup />);

    expect(screen.getByText(strings.permissionGranted)).toBeTruthy();
    expect(screen.queryByText(strings.expandAccess)).toBeNull();
    expect(screen.queryByText(strings.fixPermission)).toBeNull();
    expect(screen.queryByText(strings.openSettings)).toBeNull();

    // `last` on the status row ⇒ nothing rendered after it inside its
    // wrapper (the old code drew a divider under the card's final row).
    const statusRow = screen.getByTestId('permission-status-row');
    expect(elementsAfter(statusRow)).toHaveLength(0);
  });

  it('LIMITED grant: the status row is NOT last — the fix rows follow with a divider', async () => {
    useSettingsStore.setState({
      hydrated: true,
      permission: { granted: true, limited: true, canAskAgain: true, checkedAt: 1 },
    });
    const screen = await render(<LibraryGroup />);
    const statusRow = screen.getByTestId('permission-status-row');
    expect(elementsAfter(statusRow).length).toBe(1); // the divider
  });

  it('DENIED: keeps «إصلاح الوصول» + «فتح إعدادات النظام»', async () => {
    useSettingsStore.setState({
      hydrated: true,
      permission: { granted: false, limited: false, canAskAgain: true, checkedAt: 1 },
    });
    const screen = await render(<LibraryGroup />);

    expect(screen.getByText(strings.permissionDenied)).toBeTruthy();
    expect(screen.getByText(strings.fixPermission)).toBeTruthy();
    expect(screen.getByText(strings.openSettings)).toBeTruthy();
    expect(screen.queryByText(strings.expandAccess)).toBeNull();
  });

  it('«توسيع التحديد» re-requests the video permission', async () => {
    useSettingsStore.setState({
      hydrated: true,
      permission: { granted: true, limited: true, canAskAgain: true, checkedAt: 1 },
    });
    const screen = await render(<LibraryGroup />);
    fireEvent.press(screen.getByText(strings.expandAccess));
    expect(readVideoPermission).toHaveBeenCalledTimes(1);
    expect(openSystemSettings).not.toHaveBeenCalled();
  });
});

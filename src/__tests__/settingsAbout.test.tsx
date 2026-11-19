import { fireEvent, render, waitFor } from '@testing-library/react-native';
import SettingsTab from '../app/(tabs)/settings';
import { AboutGroup } from '../features/settings/groups/AboutGroup';
import { shareErrorLog } from '../ui/errorLog';
import { useUiStore } from '../state/uiStore';
import { strings } from '../ui/strings.ar';

/**
 * S-01 acceptance pack — the real «حول التطبيق» page:
 *
 * - the settings tab's «حول التطبيق» section now OPENS a page: pressing
 *   «عن My Reels» routes to /settings/about (the quick «إرسال سجل
 *   الأخطاء» row stays),
 * - the About page shows the app identity (name, description, version AND
 *   build number), the privacy promises (offline / no ads / local data)
 *   and the license & support rows,
 * - the share-log row tells the truth about WHY a share did not happen
 *   (S-11's three-way result).
 */

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: jest.fn(() => true),
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({
  default: {
    expoConfig: { version: '6.10.1', android: { versionCode: 29 } },
  },
}));

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: () => null,
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
  waitForErrorLogWrites: jest.fn(async () => undefined),
  shareErrorLog: jest.fn(),
}));

describe('settings tab «حول التطبيق» section (S-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({ toast: null });
  });

  it('renders BOTH rows: «عن My Reels» and the quick error-log row', async () => {
    const screen = await render(<SettingsTab />);
    expect(screen.getByText(strings.aboutAppRow)).toBeTruthy();
    expect(screen.getByText(strings.sendErrorLog)).toBeTruthy();
  });

  it('opens /settings/about when the About row is pressed', async () => {
    const screen = await render(<SettingsTab />);
    fireEvent.press(screen.getByText(strings.aboutAppRow));
    expect(mockPush).toHaveBeenCalledWith('/settings/about');
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});

describe('AboutGroup — /settings/about page body (S-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({ toast: null });
  });

  it('shows the app identity: name, description, version AND build number', async () => {
    const screen = await render(<AboutGroup />);
    expect(screen.getByText(strings.appName)).toBeTruthy();
    expect(screen.getByText(strings.aboutDescription)).toBeTruthy();
    expect(screen.getByText(`${strings.versionLabel} 6.10.1`)).toBeTruthy();
    expect(screen.getByText(`${strings.buildLabel} 29`)).toBeTruthy();
  });

  it('states the three privacy promises: offline, no ads/tracking, local data', async () => {
    const screen = await render(<AboutGroup />);
    expect(screen.getByText(strings.aboutOfflineTitle)).toBeTruthy();
    expect(screen.getByText(strings.aboutOfflineHint)).toBeTruthy();
    expect(screen.getByText(strings.aboutNoAdsTitle)).toBeTruthy();
    expect(screen.getByText(strings.aboutLocalTitle)).toBeTruthy();
    expect(screen.getByText(strings.aboutLocalHint)).toBeTruthy();
  });

  it('carries the license row and the shareable error-log row', async () => {
    const screen = await render(<AboutGroup />);
    expect(screen.getByText(strings.aboutLicenseRow)).toBeTruthy();
    expect(screen.getByText(strings.sendErrorLog)).toBeTruthy();
  });

  it('says «لا يوجد سجل» only for a truly empty log, and the failure toast for a failed share (S-11)', async () => {
    (shareErrorLog as jest.Mock).mockResolvedValueOnce('empty');
    const screen = await render(<AboutGroup />);
    fireEvent.press(screen.getByText(strings.sendErrorLog));
    await waitFor(() => {
      expect(useUiStore.getState().toast?.message).toBe(strings.errorLogEmptyToast);
    });
    expect(useUiStore.getState().toast?.message).not.toBe(strings.errorLogShareFailedToast);

    (shareErrorLog as jest.Mock).mockResolvedValueOnce('unavailable');
    fireEvent.press(screen.getByText(strings.sendErrorLog));
    await waitFor(() => {
      expect(useUiStore.getState().toast?.message).toBe(strings.errorLogShareFailedToast);
    });
  });

  it('stays silent (no toast) when the log shares successfully', async () => {
    (shareErrorLog as jest.Mock).mockResolvedValueOnce('shared');
    const screen = await render(<AboutGroup />);
    fireEvent.press(screen.getByText(strings.sendErrorLog));
    // Give the promise chain a beat to settle.
    await waitFor(() => {
      expect(shareErrorLog).toHaveBeenCalledTimes(1);
    });
    expect(useUiStore.getState().toast).toBeNull();
  });
});

import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { LimitedAccessBanner } from '../features/onboarding/LimitedAccessBanner';
import { presentPermissionsPicker, readVideoPermission } from '../services/permissions';
import { syncLibrary } from '../services/mediaSync';
import { strings } from '../ui/strings.ar';

/**
 * G-06 (phase-5 audit) — after expanding partial access (Android 14+) the
 * banner used to vanish while the newly granted videos never reached the
 * library: the code only re-read the permission, and the AppState focus
 * listener refuses to re-sync within 30s of the last completed sync. A
 * successful pick must trigger syncLibrary({ manual: true }) immediately.
 */

jest.mock('../services/permissions', () => ({
  presentPermissionsPicker: jest.fn(async () => true),
  readVideoPermission: jest.fn(async () => undefined),
}));

jest.mock('../services/mediaSync', () => ({
  syncLibrary: jest.fn(async () => ({
    status: 'ok',
    result: { added: 0, updated: 0, missing: 0, relinked: 0 },
  })),
}));

describe('LimitedAccessBanner — expand access (G-06)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('a successful pick re-reads the permission, hides the banner and runs a MANUAL sync', async () => {
    const screen = await render(<LimitedAccessBanner />);
    expect(screen.getByText(strings.limitedAccessBanner)).toBeTruthy();

    await fireEvent.press(screen.getByText(strings.expandAccess));

    await waitFor(() => {
      expect(syncLibrary).toHaveBeenCalledWith({ manual: true });
    });
    expect(readVideoPermission).toHaveBeenCalledTimes(1);
    // The banner dismissed itself after the successful pick.
    await waitFor(() => {
      expect(screen.queryByText(strings.limitedAccessBanner)).toBeNull();
    });
  });

  it('a cancelled pick runs no sync and keeps the banner', async () => {
    jest.mocked(presentPermissionsPicker).mockResolvedValueOnce(false);
    const screen = await render(<LimitedAccessBanner />);

    await fireEvent.press(screen.getByText(strings.expandAccess));

    await waitFor(() => {
      expect(presentPermissionsPicker).toHaveBeenCalledTimes(1);
    });
    expect(readVideoPermission).not.toHaveBeenCalled();
    expect(syncLibrary).not.toHaveBeenCalled();
    expect(screen.getByText(strings.limitedAccessBanner)).toBeTruthy();
  });
});

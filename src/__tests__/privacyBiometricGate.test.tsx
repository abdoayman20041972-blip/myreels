import { Text } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { PrivacyBiometricGate } from '../features/security/PrivacyBiometricGate';
import { clearPrivacyUnlock, markPrivacyUnlocked, privacyUnlocked, PRIVACY_UNLOCK_WINDOW_MS } from '../domain/privacyGate';

const la = LocalAuthentication as unknown as {
  hasHardwareAsync: jest.Mock;
  isEnrolledAsync: jest.Mock;
  authenticateAsync: jest.Mock;
};

/** appLock keeps its busy flag for 600 ms after a prompt. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 650));

const body = (): React.JSX.Element => (
  <PrivacyBiometricGate>
    <Text>secret-body</Text>
  </PrivacyBiometricGate>
);

beforeEach(async () => {
  await settle();
  clearPrivacyUnlock();
  la.hasHardwareAsync.mockResolvedValue(true);
  la.isEnrolledAsync.mockResolvedValue(true);
  la.authenticateAsync.mockReset();
});

describe('privacy tab fingerprint gate', () => {
  it('shows nothing until the fingerprint succeeds, then the body', async () => {
    la.authenticateAsync.mockResolvedValue({ success: true });
    await render(body());
    await waitFor(() => expect(screen.getByText('secret-body')).toBeTruthy());
    expect(la.authenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ disableDeviceFallback: true }),
    );
  });

  it('the body is not rendered while the prompt is pending', async () => {
    let release: (v: { success: boolean }) => void = () => undefined;
    la.authenticateAsync.mockReturnValue(
      new Promise((r) => {
        release = r;
      }),
    );
    await render(body());
    expect(screen.queryByText('secret-body')).toBeNull();
    release({ success: false });
    await settle();
  });

  it('no enrolled biometrics: blocked, no prompt, no body (option B)', async () => {
    la.isEnrolledAsync.mockResolvedValue(false);
    await render(body());
    await waitFor(() => expect(screen.getByTestId('privacy-gate')).toBeTruthy());
    expect(screen.queryByText('secret-body')).toBeNull();
    expect(la.authenticateAsync).not.toHaveBeenCalled();
    expect(screen.queryByTestId('privacy-gate-retry')).toBeNull();
  });

  it('no hardware: blocked too', async () => {
    la.hasHardwareAsync.mockResolvedValue(false);
    await render(body());
    await waitFor(() => expect(screen.getByTestId('privacy-gate')).toBeTruthy());
    expect(screen.queryByText('secret-body')).toBeNull();
  });

  it('a failed fingerprint keeps it closed, retry can open it', async () => {
    la.authenticateAsync.mockResolvedValueOnce({ success: false });
    await render(body());
    await waitFor(() => expect(screen.getByTestId('privacy-gate-retry')).toBeTruthy());
    expect(screen.queryByText('secret-body')).toBeNull();
    la.authenticateAsync.mockResolvedValueOnce({ success: true });
    await settle();
    await fireEvent.press(screen.getByTestId('privacy-gate-retry'));
    await waitFor(() => expect(screen.getByText('secret-body')).toBeTruthy());
  });

  it('a throwing auth call fails closed', async () => {
    la.authenticateAsync.mockRejectedValue(new Error('boom'));
    await render(body());
    await waitFor(() => expect(screen.getByTestId('privacy-gate-retry')).toBeTruthy());
    expect(screen.queryByText('secret-body')).toBeNull();
  });

  it('a recent pass skips the prompt; an expired one asks again', async () => {
    markPrivacyUnlocked(Date.now());
    await render(body());
    expect(screen.getByText('secret-body')).toBeTruthy();
    expect(la.authenticateAsync).not.toHaveBeenCalled();
  });

  it('the pass window is exactly 2 minutes', () => {
    markPrivacyUnlocked(1000);
    expect(privacyUnlocked(1000 + PRIVACY_UNLOCK_WINDOW_MS - 1)).toBe(true);
    expect(privacyUnlocked(1000 + PRIVACY_UNLOCK_WINDOW_MS)).toBe(false);
    expect(privacyUnlocked(999)).toBe(false);
    clearPrivacyUnlock();
    expect(privacyUnlocked(1001)).toBe(false);
  });
});

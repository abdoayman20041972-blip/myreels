import { AppState, Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { PrivacyBiometricGate } from '../features/security/PrivacyBiometricGate';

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

  it('every entry asks for the fingerprint again (no remembered pass)', async () => {
    la.authenticateAsync.mockResolvedValue({ success: true });
    const first = await render(body());
    await waitFor(() => expect(screen.getByText('secret-body')).toBeTruthy());
    first.unmount();
    await settle();
    await render(body());
    await waitFor(() => expect(la.authenticateAsync).toHaveBeenCalledTimes(2));
  });

  it('going to the background closes an open tab', async () => {
    la.authenticateAsync.mockResolvedValue({ success: true });
    let cb: (s: string) => void = () => undefined;
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation(((_: string, f: (s: string) => void) => {
        cb = f;
        return { remove: () => undefined };
      }) as never);
    await render(body());
    await waitFor(() => expect(screen.getByText('secret-body')).toBeTruthy());
    await act(async () => cb('background'));
    expect(screen.queryByText('secret-body')).toBeNull();
    spy.mockRestore();
  });
});

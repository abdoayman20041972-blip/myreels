import { render, act } from '@testing-library/react-native';
import { AppLockGate } from '../features/security/AppLockGate';
import { useLockStore } from '../state/lockStore';
import { useFacadeStore } from '../state/facadeStore';
import { useSettingsStore } from '../state/settingsStore';
import { authenticateUser } from '../services/appLock';

/**
 * The fingerprint must never prompt over a facade (fake app). It is offered
 * only after the facade's secret entry reveals the real lock screen.
 */
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({}) as never) }));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {},
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));
jest.mock('../services/vaultCrypto', () => ({ clearDecryptedUriCache: jest.fn() }));
jest.mock('../services/appLock', () => ({
  authenticateUser: jest.fn(async () => false),
  isBiometricAvailable: jest.fn(async () => true),
  authBusy: false,
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/haptics', () => ({
  hapticError: jest.fn(),
  hapticSelect: jest.fn(),
  hapticSuccess: jest.fn(),
}));
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
  errorLogEntries: jest.fn(() => []),
  shareErrorLogText: jest.fn(() => ''),
  clearErrorLog: jest.fn(),
}));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('biometric vs facade', () => {
  beforeEach(() => {
    (authenticateUser as jest.Mock).mockClear();
    useSettingsStore.setState({
      appLockEnabled: true,
      appLockMethod: 'biometric',
    } as never);
    useFacadeStore.setState({ active: false, kind: null, revealLock: false });
    useLockStore.setState({ locked: false });
  });

  it('does not prompt while a facade covers the lock', async () => {
    await render(<AppLockGate />);
    await act(async () => {
      useFacadeStore.getState().engage('weather');
      useLockStore.getState().setLocked(true);
    });
    await flush();
    expect(authenticateUser).not.toHaveBeenCalled();
  });

  it('prompts once the secret entry has revealed the real lock', async () => {
    await render(<AppLockGate />);
    await act(async () => {
      useFacadeStore.getState().engage('weather');
      useLockStore.getState().setLocked(true);
    });
    await flush();
    await act(async () => {
      useFacadeStore.getState().setRevealLock(true);
    });
    await flush();
    expect(authenticateUser).toHaveBeenCalledTimes(1);
  });

  it('still prompts normally when no facade is active', async () => {
    await render(<AppLockGate />);
    await act(async () => {
      useLockStore.getState().setLocked(true);
    });
    await flush();
    expect(authenticateUser).toHaveBeenCalledTimes(1);
  });
});

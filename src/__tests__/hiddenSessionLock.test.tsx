import { render, act } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { AppLockGate } from '../features/security/AppLockGate';
import { useUiStore } from '../state/uiStore';

/**
 * H-11 (تقرير المرحلة 6) — the hidden-folder session must RELOCK when the
 * app really backgrounds (even with the app lock disabled or its timeout
 * long), but NOT during the momentary backgrounding an Android 13+ system
 * dialog causes (delete confirms, share sheets) nor inside the post-dialog
 * grace window — kicking the user out mid-flow would be wrong.
 *
 * The relock lives in AppLockGate's AppState listener (always mounted above
 * the navigator), guarded by the same isLockSuppressed predicate the app
 * lock itself uses.
 */

type AppStateHandler = (state: string) => void;
const mockAppStateHandlers = new Set<AppStateHandler>();

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({}) as never),
}));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    hiddenPwSalt: 'hidden_pw_salt',
    hiddenPwHash: 'hidden_pw_hash',
    hiddenBiometricUnlock: 'hidden_biometric_unlock',
  },
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));
jest.mock('../services/vaultCrypto', () => ({
  clearDecryptedUriCache: jest.fn(),
}));
jest.mock('../services/appLock', () => ({
  authenticateUser: jest.fn(async () => true),
  isBiometricAvailable: jest.fn(async () => false),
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
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: () => null,
}));

beforeAll(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation(
    ((_type: unknown, handler: unknown) => {
      mockAppStateHandlers.add(handler as AppStateHandler);
      return {
        remove: () => {
          mockAppStateHandlers.delete(handler as AppStateHandler);
        },
      };
    }) as never,
  );
});

afterAll(() => {
  (AppState.addEventListener as jest.Mock).mockRestore();
});

async function fireAppState(state: string): Promise<void> {
  await act(async () => {
    mockAppStateHandlers.forEach((handler) => handler(state));
  });
}

beforeEach(() => {
  mockAppStateHandlers.clear();
  useUiStore.setState({
    hiddenUnlocked: true,
    systemDialogActive: false,
    lockSuppressedUntil: 0,
    pipActive: false,
  } as never);
});

describe('H-11: the hidden session relocks on REAL backgrounding', () => {
  it('backgrounding relocks hiddenUnlocked', async () => {
    const screen = await render(<AppLockGate />);
    expect(useUiStore.getState().hiddenUnlocked).toBe(true);

    await fireAppState('background');

    expect(useUiStore.getState().hiddenUnlocked).toBe(false);
    await screen.unmount();
  });

  it('an ACTIVE system dialog (delete confirm / share sheet) does NOT relock', async () => {
    const screen = await render(<AppLockGate />);
    useUiStore.setState({ systemDialogActive: true } as never);

    await fireAppState('background');

    expect(useUiStore.getState().hiddenUnlocked).toBe(true);
    await screen.unmount();
  });

  it('the post-dialog grace window does NOT relock', async () => {
    const screen = await render(<AppLockGate />);
    useUiStore.setState({ lockSuppressedUntil: Date.now() + 2500 } as never);

    await fireAppState('background');

    expect(useUiStore.getState().hiddenUnlocked).toBe(true);
    await screen.unmount();
  });
});

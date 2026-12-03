import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PasswordSheet } from '../features/security/PasswordSheet';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/** L3 (review) — a custom 8-digit entry key cannot become the app-lock password. */
const mockIsFacadeKey = jest.fn(async (t: string) => t.trim() === '87654321');
jest.mock('../services/facadeKey', () => ({ isFacadeKey: (t: string) => mockIsFacadeKey(t) }));
// RNGH renders fine under jest except the detector; stub it like
// powerGestures.test.tsx does (GestureHandlerRootView comes from actual).
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  return {
    ...actual,
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

// Icon pulls @expo/vector-icons → expo-font → expo-asset (unresolvable in
// jest); PinPadSheet's keypad uses it.
jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({}) as never),
}));

const mockSetSetting = jest.fn(async (_db: unknown, _key: string, _value: string) => {});
const mockDeleteSetting = jest.fn(async (_db: unknown, _key: string) => {});
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    appLockEnabled: 'app_lock_enabled',
    appLockMethod: 'app_lock_method',
    appLockBiometricAlso: 'app_lock_biometric_also',
    appLockPasswordSalt: 'app_lock_password_salt',
    appLockPasswordHash: 'app_lock_password_hash',
    appLockPatternSalt: 'app_lock_pattern_salt',
    appLockPatternHash: 'app_lock_pattern_hash',
    appLockPinSalt: 'app_lock_pin_salt',
    appLockPinHash: 'app_lock_pin_hash',
    appLockFails: 'app_lock_fails',
    appLockLockUntil: 'app_lock_lock_until',
  },
  getSetting: jest.fn(async () => null),
  setSetting: (...args: unknown[]) =>
    mockSetSetting(...(args as [unknown, string, string])),
  deleteSetting: (...args: unknown[]) =>
    mockDeleteSetting(...(args as [unknown, string])),
}));

function resetStore(): void {
  useSettingsStore.setState({
    appLockEnabled: false,
    appLockMethod: null,
    appLockBiometricAlso: false,
    appLockPinSalt: null,
    appLockPinHash: null,
    appLockPasswordSalt: null,
    appLockPasswordHash: null,
    appLockPatternSalt: null,
    appLockPatternHash: null,
    appLockFails: 0,
    appLockLockUntil: 0,
  } as never);
}

type Screen = Awaited<ReturnType<typeof render>>;

async function typeInto(screen: Screen, placeholder: string, text: string): Promise<void> {
  const input = screen.getByPlaceholderText(placeholder);
  await act(async () => {
    input.props.onChangeText?.(text);
  });
}

describe('L3 — the live entry key is reserved as a lock secret', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetStore();
  });

  it('refuses a password equal to the custom entry key before the confirm step', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PasswordSheet visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.lockPasswordSetNew, '87654321');
    fireEvent.press(screen.getByLabelText(strings.confirm));
    await waitFor(() => {
      expect(screen.queryByText(new RegExp(strings.lockPasswordReservedFacade.slice(0, 20)))).not.toBeNull();
    });
    expect(screen.queryByText(strings.lockPasswordConfirmNew)).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().appLockPasswordHash).toBeNull();
  }, 20000);

  it('a different 8-digit password still goes through to the confirm step', async () => {
    const screen = await render(
      <PasswordSheet visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    await typeInto(screen, strings.lockPasswordSetNew, '12345678');
    fireEvent.press(screen.getByLabelText(strings.confirm));
    await waitFor(() => {
      expect(screen.queryByText(strings.lockPasswordConfirmNew)).not.toBeNull();
    });
  }, 20000);
});

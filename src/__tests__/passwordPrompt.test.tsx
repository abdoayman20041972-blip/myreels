import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PasswordPrompt } from '../features/security/PasswordPrompt';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/**
 * Phase-1 security report — the HIDDEN-FOLDER password prompt.
 *
 * - L-07: the «نسيت كلمة السر؟» biometric escape must respect the
 *   «فتح المجلد الخفي بالبصمة» setting: with it OFF the button must not
 *   render at all (it used to open the folder via fingerprint/device-PIN
 *   no matter what the user chose).
 * - L-10: the keyboard's Done key submits (verify + set flows), and the
 *   keyboard lift now rides the Sheet's `offset` translate instead of
 *   clipping padding.
 */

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

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({}) as never),
}));

const mockSetSetting = jest.fn(async (_db: unknown, _key: string, _value: string) => {});
const mockDeleteSetting = jest.fn(async (_db: unknown, _key: string) => {});
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    hiddenPwSalt: 'hidden_pw_salt',
    hiddenPwHash: 'hidden_pw_hash',
    hiddenBiometricUnlock: 'hidden_biometric_unlock',
  },
  getSetting: jest.fn(async () => null),
  setSetting: (...args: unknown[]) =>
    mockSetSetting(...(args as [unknown, string, string])),
  deleteSetting: (...args: unknown[]) =>
    mockDeleteSetting(...(args as [unknown, string])),
}));

/** The rendered-screen type from @testing-library/react-native. */
type Screen = Awaited<ReturnType<typeof render>>;

/** RN 0.88 + RNTL 14: set a Modal-hosted TextInput's text via its live prop. */
async function typeInto(screen: Screen, placeholder: string, text: string): Promise<void> {
  const input = screen.getByPlaceholderText(placeholder);
  await act(async () => {
    input.props.onChangeText?.(text);
  });
}

describe('L-07: the forgot-password escape respects hiddenBiometricUnlock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      hiddenPwSalt: null,
      hiddenPwHash: null,
      hiddenBiometricUnlock: true,
      hiddenPwFails: 0,
      hiddenPwLockUntil: 0,
    } as never);
  });

  it('verify mode WITH the setting on: the button is offered', async () => {
    await useSettingsStore.getState().setHiddenPassword('hidden123');
    const screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.forgotPassword)).not.toBeNull();
  });

  it('verify mode WITH the setting OFF: the button is GONE', async () => {
    await useSettingsStore.getState().setHiddenPassword('hidden123');
    useSettingsStore.setState({ hiddenBiometricUnlock: false } as never);
    const screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.forgotPassword)).toBeNull();
  });

  it('set mode: the button never renders (there is nothing to forget yet)', async () => {
    const screen = await render(
      <PasswordPrompt visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.forgotPassword)).toBeNull();
  });

  it('set mode with biometric OFF: the honest recovery hint is shown', async () => {
    useSettingsStore.setState({ hiddenBiometricUnlock: false } as never);
    const screen = await render(
      <PasswordPrompt visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(new RegExp('فتح المجلد الخفي بالبصمة'))).not.toBeNull();
  });
});

describe('L-10: the keyboard Done key submits', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      hiddenPwSalt: null,
      hiddenPwHash: null,
      hiddenBiometricUnlock: false,
      hiddenPwFails: 0,
      hiddenPwLockUntil: 0,
    } as never);
  });

  it('verify mode: submitEditing on the entry field runs the verify', async () => {
    await useSettingsStore.getState().setHiddenPassword('hidden123');
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.enterPassword, 'hidden123');
    fireEvent(screen.getByPlaceholderText(strings.enterPassword), 'submitEditing');
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith(true);
    });
  }, 20000);

  it('set mode: submitEditing on the CONFIRM field saves the password', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.setPassword, 'hidden123');
    await typeInto(screen, strings.confirmPassword, 'hidden123');
    fireEvent(screen.getByPlaceholderText(strings.confirmPassword), 'submitEditing');
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith(true);
    });
    expect(useSettingsStore.getState().hiddenPwHash).toMatch(/^v2\$\d+\$/);
  }, 20000);
});

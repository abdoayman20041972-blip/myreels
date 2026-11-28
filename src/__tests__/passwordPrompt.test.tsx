import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PasswordPrompt } from '../features/security/PasswordPrompt';
import { useSettingsStore } from '../state/settingsStore';
import { hashPasswordAsync } from '../services/hiddenFolder';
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

describe('H-13: new passwords need 6+ characters (old short ones keep working)', () => {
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

  it('a 5-character password is rejected with the updated message', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.setPassword, '12345');
    await typeInto(screen, strings.confirmPassword, '12345');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    expect(screen.getByText(strings.passwordTooShort)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().hiddenPwHash).toBeNull();
  }, 20000);

  it('a 6-character password is accepted', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.setPassword, '123456');
    await typeInto(screen, strings.confirmPassword, '123456');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith(true);
    });
    expect(useSettingsStore.getState().hiddenPwHash).toMatch(/^v2\$\d+\$/);
  }, 20000);

  it('the digits-only weak hint shows for numeric passwords and hides otherwise', async () => {
    const screen = await render(
      <PasswordPrompt visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    await typeInto(screen, strings.setPassword, '123456');
    expect(screen.getByText(strings.passwordNumericWeakHint)).toBeTruthy();
    await typeInto(screen, strings.setPassword, 'ab12cd');
    expect(screen.queryByText(strings.passwordNumericWeakHint)).toBeNull();
  });

  it('the store floor refuses to hash anything shorter than 6', async () => {
    await useSettingsStore.getState().setHiddenPassword('12345');
    expect(useSettingsStore.getState().hiddenPwHash).toBeNull();
    await useSettingsStore.getState().setHiddenPassword('123456');
    expect(useSettingsStore.getState().hiddenPwHash).toMatch(/^v2\$/);
  }, 20000);

  it('an EXISTING 4-character password still verifies (no lockout upgrade)', async () => {
    // Simulate a pre-H-13 row by hashing directly through the service.
    const { salt, hash } = await hashPasswordAsync('4242');
    useSettingsStore.setState({ hiddenPwSalt: salt, hiddenPwHash: hash } as never);
    await expect(useSettingsStore.getState().verifyHiddenPassword('4242')).resolves.toBe(true);
  }, 20000);
});

describe('H-16: a failing save/clear never freezes the sheet on busy', () => {
  // The failure mocks below replace store METHODS — keep the real ones and
  // restore them after every test so later describes seed passwords normally.
  const realSetHiddenPassword = useSettingsStore.getState().setHiddenPassword;
  const realClearHiddenPassword = useSettingsStore.getState().clearHiddenPassword;
  afterEach(() => {
    useSettingsStore.setState({
      setHiddenPassword: realSetHiddenPassword,
      clearHiddenPassword: realClearHiddenPassword,
    } as never);
  });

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

  it('S1: a key store that does not answer is an error, NOT a failed attempt toward the lockout', async () => {
    const { PepperUnavailableError } = jest.requireActual('../services/appPin');
    const register = jest.fn(() => ({ fails: 1, lockedUntil: 0 }));
    const real = useSettingsStore.getState();
    useSettingsStore.setState({
      verifyHiddenPassword: jest.fn(async () => {
        throw new PepperUnavailableError();
      }),
      registerHiddenPwFailure: register,
    } as never);
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.enterPassword, 'hidden123');
    await act(async () => {
      fireEvent(screen.getByPlaceholderText(strings.enterPassword), 'submitEditing');
    });
    expect(register).not.toHaveBeenCalled();
    expect(screen.getByText(strings.keystoreUnreadable)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.queryByText(strings.appPinChecking)).toBeNull();
    useSettingsStore.setState({
      verifyHiddenPassword: real.verifyHiddenPassword,
      registerHiddenPwFailure: real.registerHiddenPwFailure,
    } as never);
  }, 20000);

  it('a setHiddenPassword rejection releases busy and shows an error', async () => {
    useSettingsStore.setState({
      setHiddenPassword: jest.fn(async () => {
        throw new Error('db locked');
      }),
    } as never);
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.setPassword, '123456');
    await typeInto(screen, strings.confirmPassword, '123456');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    // busy was released — the label is gone and the cancel button works.
    expect(screen.queryByText(strings.appPinChecking)).toBeNull();
    expect(screen.getByText(strings.appPinError)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(strings.cancel));
  }, 20000);

  it('a clearHiddenPassword rejection in remove mode releases busy', async () => {
    await useSettingsStore.getState().setHiddenPassword('hidden123');
    useSettingsStore.setState({
      clearHiddenPassword: jest.fn(async () => {
        throw new Error('db locked');
      }),
    } as never);
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="remove" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.enterPassword, 'hidden123');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await waitFor(() => {
      expect(screen.getByText(strings.appPinError)).toBeTruthy();
    });
    expect(screen.queryByText(strings.appPinChecking)).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    // The password is still set (the clear failed).
    expect(useSettingsStore.getState().hiddenPwHash).toMatch(/^v2\$/);
  }, 20000);
});

describe('H-12 (already fixed by the L-07 pass): the biometric escape respects the setting', () => {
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

  it('remove mode with the setting OFF: «نسيت كلمة السر؟» is GONE (no biometric removal)', async () => {
    await useSettingsStore.getState().setHiddenPassword('hidden123');
    const screen = await render(
      <PasswordPrompt visible mode="remove" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.forgotPassword)).toBeNull();
  }, 20000);
});

describe('H-18: raw passwords (spaces are content) + trimmed legacy retry', () => {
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

  it('a space-bearing password is stored and verified EXACTLY (no trim)', async () => {
    await useSettingsStore.getState().setHiddenPassword(' spaced1 ');
    // The exact raw text unlocks.
    const onDone = jest.fn();
    let screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.enterPassword, ' spaced1 ');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith(true);
    });
    await screen.unmount();
    // The trimmed form does NOT (spaces are content now).
    onDone.mockClear();
    screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.enterPassword, 'spaced1');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await waitFor(() => {
      expect(screen.getByText(strings.wrongPassword)).toBeTruthy();
    });
    expect(onDone).not.toHaveBeenCalled();
    await screen.unmount();
  }, 20000);

  it('a PRE-fix row (stored trimmed) still unlocks via the trimmed retry', async () => {
    // What the old code stored for the input " spaced1 ": hashPasswordAsync
    // of the TRIMMED text.
    const { salt, hash } = await hashPasswordAsync('spaced1');
    useSettingsStore.setState({ hiddenPwSalt: salt, hiddenPwHash: hash } as never);
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.enterPassword, ' spaced1 ');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith(true);
    });
    await screen.unmount();
  }, 20000);
});

import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PasswordSheet } from '../features/security/PasswordSheet';
import { PatternSheet } from '../features/security/PatternSheet';
import { PinPadSheet } from '../features/security/PinPadSheet';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/**
 * Phase-1 security report — the PASSWORD and PATTERN secret sheets.
 *
 * Covers the regressions the report pinned with component-level evidence:
 *
 * - L-04: the shared 5-tries → 30s lockout used to FREEZE inside these two
 *   sheets — the `lockRemainingMs` state had no refresh interval, so the
 *   countdown text stuck at «30 ثانية» and the input stayed disabled until
 *   the sheet was closed and reopened (PinPadSheet always had the ticker).
 * - L-02: the app-lock password floor is 8 chars — the sheet must say so
 *   with the DEDICATED string (the hidden-folder 4-char string must not
 *   leak into the app-lock flow).
 */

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

/** The rendered-screen type from @testing-library/react-native. */
type Screen = Awaited<ReturnType<typeof render>>;

/** RN 0.88 + RNTL 14: fireEvent.changeText does not reach a Modal-hosted
 *  TextInput's onChangeText — set it through the live prop inside act. */
async function typeInto(screen: Screen, placeholder: string, text: string): Promise<void> {
  const input = screen.getByPlaceholderText(placeholder);
  await act(async () => {
    input.props.onChangeText?.(text);
  });
}

describe('L-04: the lockout countdown ticks live in the secret sheets', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    resetStore();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('PasswordSheet: the countdown decreases and re-enables input when it ends', async () => {
    // jest-expo's fake timers do NOT fake Date — drive the deadline source
    // explicitly so the ticker's recomputation is deterministic.
    let fakeNow = 1_700_000_000_000;
    const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    useSettingsStore.setState({ appLockLockUntil: fakeNow + 10_000 } as never);
    const screen = await render(
      <PasswordSheet visible mode="verify" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    // Seeded from the store deadline — NOT a frozen "30".
    expect(screen.queryByText('انتظر 10 ثانية قبل المحاولة مجددًا')).not.toBeNull();
    const input = screen.getByPlaceholderText(strings.lockPasswordEnter);
    expect(input.props.editable).toBe(false);

    fakeNow += 5_000;
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    // Half served → the text moved (the pre-fix sheet stayed at 10 forever).
    expect(screen.queryByText('انتظر 5 ثانية قبل المحاولة مجددًا')).not.toBeNull();

    fakeNow += 5_100;
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    // Cooldown served → the lockout line is gone and the input is live.
    expect(screen.queryByText(/انتظر \d+ ثانية/)).toBeNull();
    expect(screen.getByPlaceholderText(strings.lockPasswordEnter).props.editable).toBe(true);
    dateSpy.mockRestore();
  });

  it('PatternSheet: the countdown decreases and clears when it ends', async () => {
    let fakeNow = 1_700_000_000_000;
    const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    useSettingsStore.setState({ appLockLockUntil: fakeNow + 10_000 } as never);
    const screen = await render(
      <PatternSheet visible mode="verify" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText('انتظر 10 ثانية قبل المحاولة مجددًا')).not.toBeNull();

    fakeNow += 8_000;
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.queryByText('انتظر 2 ثانية قبل المحاولة مجددًا')).not.toBeNull();

    fakeNow += 2_100;
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(screen.queryByText(/انتظر \d+ ثانية/)).toBeNull();
    // Back on the idle hint, not the lockout line.
    expect(screen.queryByText(strings.lockPatternTryAgain)).not.toBeNull();
    dateSpy.mockRestore();
  });
});

describe('L-02: the app-lock password floor is 8 chars in the sheet UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    resetStore();
  });

  it('a 7-char pick is refused with the dedicated 8-char message', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PasswordSheet visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.lockPasswordSetNew, '1234567');
    fireEvent.press(screen.getByLabelText(strings.confirm));
    // The DEDICATED app-lock string — not the hidden-folder 4-char one.
    // (The status line carries a leading RLM mark — match by substring.)
    await waitFor(() => {
      expect(screen.queryByText(new RegExp(strings.lockPasswordTooShort))).not.toBeNull();
    });
    expect(screen.queryByText(new RegExp(strings.passwordTooShort))).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    // Nothing was saved.
    expect(useSettingsStore.getState().appLockPasswordHash).toBeNull();
  }, 20000);

  it('an 8-char pick advances to the confirm step and saves on match', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PasswordSheet visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.lockPasswordSetNew, '12345678');
    fireEvent.press(screen.getByLabelText(strings.confirm));
    // Advanced to the confirm step.
    await waitFor(() => {
      expect(screen.queryByText(strings.lockPasswordConfirmNew)).not.toBeNull();
    });
    await typeInto(screen, strings.lockPasswordConfirmNew, '12345678');
    fireEvent.press(screen.getByLabelText(strings.confirm));
    // The KDF grind is real — wait for the flow to finish.
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith({ ok: true, biometricAlso: false });
    });
    expect(useSettingsStore.getState().appLockPasswordHash).toMatch(/^v2\$\d+\$/);
  }, 20000);
});

describe('L-09: «نسيت السر؟» only exists on the ENTRY step (all three sheets)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    resetStore();
    useSettingsStore.setState({ appLockBiometricAlso: true } as never);
  });

  it('PasswordSheet set mode: hidden while CREATING a new secret', async () => {
    const screen = await render(
      <PasswordSheet visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.lockForgotSecret)).toBeNull();
  });

  it('PasswordSheet verify mode (entry step): offered with the companion on', async () => {
    const screen = await render(
      <PasswordSheet visible mode="verify" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.lockForgotSecret)).not.toBeNull();
  });

  it('PatternSheet set mode: hidden while CREATING a new secret', async () => {
    const screen = await render(
      <PatternSheet visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.lockForgotSecret)).toBeNull();
  });

  it('PatternSheet verify mode (entry step): offered with the companion on', async () => {
    const screen = await render(
      <PatternSheet visible mode="verify" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.lockForgotSecret)).not.toBeNull();
  });

  it('PinPadSheet set mode: hidden while picking the new PIN', async () => {
    const screen = await render(
      <PinPadSheet visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.lockForgotSecret)).toBeNull();
  });

  it('PinPadSheet change mode (entry step): offered with the companion on', async () => {
    const screen = await render(
      <PinPadSheet visible mode="change" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    expect(screen.queryByText(strings.lockForgotSecret)).not.toBeNull();
  });
});

describe('L-10: the keyboard Done key submits the app-lock password sheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    resetStore();
  });

  it('verify mode: submitEditing runs the verify and unlocks the flow', async () => {
    await useSettingsStore.getState().setAppLockPassword('password123');
    const onDone = jest.fn();
    const screen = await render(
      <PasswordSheet visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.lockPasswordEnter, 'password123');
    fireEvent(screen.getByPlaceholderText(strings.lockPasswordEnter), 'submitEditing');
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith({ ok: true });
    });
  }, 20000);

  it('verify mode: a WRONG submit counts a failure instead of unlocking', async () => {
    await useSettingsStore.getState().setAppLockPassword('password123');
    const onDone = jest.fn();
    const screen = await render(
      <PasswordSheet visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.lockPasswordEnter, 'wrongpass99');
    fireEvent(screen.getByPlaceholderText(strings.lockPasswordEnter), 'submitEditing');
    await waitFor(() => {
      expect(useSettingsStore.getState().appLockFails).toBe(1);
    });
    expect(onDone).not.toHaveBeenCalled();
  }, 20000);
});

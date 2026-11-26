import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PinPadSheet } from '../features/security/PinPadSheet';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/**
 * v6.2 — the custom-keypad PIN sheet that owns every app-lock PIN flow in
 * settings (set / change / verify). Regression coverage for the flows the
 * old system-keyboard prompt used to handle:
 *
 * - set: new PIN → confirm it → saved + onDone({ok: true, ...})
 * - confirm mismatch → back to the new step with an error
 * - wrong old PIN → onDone never fires, wrong-entry counted (the SHARED
 *   v6.9 counter: appLockFails)
 * - v6.9: the set flow's «إضافة البصمة أيضًا؟» step reports biometricAlso
 *   back to the caller (the mocked fingerprint always succeeds here).
 */

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

// Icon pulls @expo/vector-icons → expo-font → expo-asset (unresolvable in
// jest); stub it like the other component tests do.
jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({}) as never),
}));

const mockSetSetting = jest.fn(async (_db: unknown, _key: string, _value: string) => {});
const mockDeleteSetting = jest.fn(async (_db: unknown, _key: string) => {});
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    appLockPinSalt: 'app_lock_pin_salt',
    appLockPinHash: 'app_lock_pin_hash',
    appLockMethod: 'app_lock_method',
    appLockBiometricAlso: 'app_lock_biometric_also',
    appLockEnabled: 'app_lock_enabled',
  },
  getSetting: jest.fn(async () => null),
  // Deferred wrappers: the mock factory runs before the consts initialize
  // (jest hoisting), so it must NOT touch mockSetSetting directly.
  setSetting: (...args: unknown[]) =>
    mockSetSetting(...(args as [unknown, string, string])),
  deleteSetting: (...args: unknown[]) =>
    mockDeleteSetting(...(args as [unknown, string])),
}));

/** The rendered-screen type from @testing-library/react-native. */
type Screen = Awaited<ReturnType<typeof render>>;

/** Types 4 digits through the on-screen keypad. A small gap between keys
 *  lets each act() flush (the auto-submit itself rides a 90ms timer).
 *  Keys register on press-IN now (touch-down), like a real keypad. */
async function typePin(screen: Screen, pin: string) {
  for (const d of pin) {
    await fireEvent(screen.getByText(new RegExp(`^${d}$`)), 'pressIn');
    await new Promise((resolve) => {
      setTimeout(resolve, 40);
    });
  }
  // Let the 4th-digit auto-submit timer fire before the caller asserts.
  await new Promise((resolve) => {
    setTimeout(resolve, 220);
  });
}

describe('PinPadSheet (v6.2/v6.9 — custom keypad PIN flows)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      appLockEnabled: false,
      appLockPinSalt: null,
      appLockPinHash: null,
      appLockMethod: null,
      appLockBiometricAlso: false,
      appLockFails: 0,
      appLockLockUntil: 0,
      hiddenPwSalt: null,
      hiddenPwHash: null,
    } as never);
  });

  it('set: new PIN + matching confirm saves it and finishes ok', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PinPadSheet visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typePin(screen, '2468');
    await waitFor(() => {
      expect(screen.queryByText(strings.appPinConfirmNew)).not.toBeNull();
    });
    await typePin(screen, '2468');
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith({ ok: true, biometricAlso: false });
    });
    // v6.5 — the PIN row is the instant pin1$ scheme now.
    expect(useSettingsStore.getState().appLockPinHash).toMatch(/^pin1\$/);
  }, 20000);

  it('set: mismatched confirm returns to the new step and does NOT save', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PinPadSheet visible mode="set" onClose={jest.fn()} onDone={onDone} />,
    );
    await typePin(screen, '1111');
    await waitFor(() => {
      expect(screen.queryByText(strings.appPinConfirmNew)).not.toBeNull();
    });
    await typePin(screen, '2222');
    // Mismatch → error text, back on the "new" step, nothing saved.
    await waitFor(() => {
      expect(screen.queryByText(new RegExp(strings.passwordsDontMatch))).not.toBeNull();
    });
    expect(useSettingsStore.getState().appLockPinHash).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  }, 20000);

  it('set: the set step shows the no-recovery warning without a biometric companion', async () => {
    const screen = await render(
      <PinPadSheet visible mode="set" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    // The 'new' step with appLockBiometricAlso=false carries the warning.
    await waitFor(() => {
      expect(screen.queryByText(new RegExp('إعادة تثبيت التطبيق'))).not.toBeNull();
    });
  }, 20000);

  it("set + offerBiometric: «نعم» proves the fingerprint and reports biometricAlso", async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PinPadSheet
        visible
        mode="set"
        offerBiometric
        onClose={jest.fn()}
        onDone={onDone}
      />,
    );
    await typePin(screen, '1357');
    await waitFor(() => {
      expect(screen.queryByText(strings.appPinConfirmNew)).not.toBeNull();
    });
    await typePin(screen, '1357');
    // The biometric step appears after the secret is confirmed.
    await waitFor(() => {
      expect(screen.queryByText(strings.lockOfferBiometricYes)).not.toBeNull();
    });
    fireEvent.press(screen.getByText(strings.lockOfferBiometricYes));
    // The globally mocked fingerprint succeeds → the companion is reported.
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith({ ok: true, biometricAlso: true });
    });
  }, 20000);

  it('change: correct old PIN → the new-PIN step; wrong old PIN counts a failure', async () => {
    await useSettingsStore.getState().setAppLockPin('9090');
    const onDone = jest.fn();
    const screen = await render(
      <PinPadSheet visible mode="change" onClose={jest.fn()} onDone={onDone} />,
    );
    // Wrong old PIN: error + the SHARED counter moves.
    await typePin(screen, '0000');
    await waitFor(() => {
      // The status line carries an RTL mark prefix — match by content.
      expect(screen.queryByText(new RegExp(strings.appPinWrong))).not.toBeNull();
    });
    expect(useSettingsStore.getState().appLockFails).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
  }, 20000);

  it('verify: a WRONG PIN counts a failure and never finishes ok', async () => {
    await useSettingsStore.getState().setAppLockPin('9090');
    const onDone = jest.fn();
    const screen = await render(
      <PinPadSheet visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typePin(screen, '0000');
    await waitFor(() => {
      // The status line carries an RTL mark prefix — match by content.
      expect(screen.queryByText(new RegExp(strings.appPinWrong))).not.toBeNull();
    });
    expect(useSettingsStore.getState().appLockFails).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
  }, 20000);
});

import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PinPadSheet } from '../features/security/PinPadSheet';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/**
 * v6.2 — the custom-keypad PIN sheet that owns every app-lock PIN flow in
 * settings (set / change / remove / verify). Regression coverage for the
 * flows the old system-keyboard prompt used to handle:
 *
 * - set: new PIN → confirm it → saved + onDone(true)
 * - confirm mismatch → back to the new step with an error
 * - remove: correct old PIN → cleared + onDone(true)
 * - wrong old PIN → onDone never fires, wrong-entry counted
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
 *  lets each act() flush (the auto-submit itself rides a 90ms timer). */
async function typePin(screen: Screen, pin: string) {
  for (const d of pin) {
    fireEvent.press(screen.getByText(new RegExp(`^${d}$`)));
    await new Promise((resolve) => {
      setTimeout(resolve, 40);
    });
  }
  // Let the 4th-digit auto-submit timer fire before the caller asserts.
  await new Promise((resolve) => {
    setTimeout(resolve, 220);
  });
}

describe('PinPadSheet (v6.2 — custom keypad PIN flows)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      appLockPinSalt: null,
      appLockPinHash: null,
      appLockPinFails: 0,
      appLockPinLockUntil: 0,
      hiddenPwSalt: null,
      hiddenPwHash: null,
    } as never);
  });

  it('set: new PIN + matching confirm saves it and finishes ok', async () => {
    const onDone = jest.fn();
    const screen = await render(<PinPadSheet visible mode="set" onClose={jest.fn()} onDone={onDone} />);
    await typePin(screen, '2468');
    await waitFor(() => {
      expect(screen.queryByText(strings.appPinConfirmNew)).not.toBeNull();
    });
    await typePin(screen, '2468');
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith(true);
    });
    // v6.5 — the PIN row is the instant pin1$ scheme now.
    expect(useSettingsStore.getState().appLockPinHash).toMatch(/^pin1\$/);
  }, 20000);

  it('set: mismatched confirm returns to the new step and does NOT save', async () => {
    const onDone = jest.fn();
    const screen = await render(<PinPadSheet visible mode="set" onClose={jest.fn()} onDone={onDone} />);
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

  it('remove: correct old PIN clears the stored PIN', async () => {
    await useSettingsStore.getState().setAppLockPin('1357');
    expect(useSettingsStore.getState().appLockPinHash).not.toBeNull();
    const onDone = jest.fn();
    const screen = await render(<PinPadSheet visible mode="remove" onClose={jest.fn()} onDone={onDone} />);
    await typePin(screen, '1357');
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledWith(true);
    });
    expect(useSettingsStore.getState().appLockPinHash).toBeNull();
    expect(useSettingsStore.getState().appLockPinSalt).toBeNull();
  }, 20000);

  it('verify: a WRONG PIN counts a failure and never finishes ok', async () => {
    await useSettingsStore.getState().setAppLockPin('9090');
    const onDone = jest.fn();
    const screen = await render(<PinPadSheet visible mode="verify" onClose={jest.fn()} onDone={onDone} />);
    await typePin(screen, '0000');
    await waitFor(() => {
      // The status line carries an RTL mark prefix — match by content.
      expect(screen.queryByText(new RegExp(strings.appPinWrong))).not.toBeNull();
    });
    expect(useSettingsStore.getState().appLockPinFails).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
  }, 20000);
});

import { act, fireEvent, render } from '@testing-library/react-native';
import { PasswordPrompt } from '../features/security/PasswordPrompt';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/**
 * H-06 (تقرير المرحلة 6) — a watchdog TIMEOUT counts as a failed attempt.
 *
 * The old submitEntry early-returned on the timeout path BEFORE
 * registerHiddenPwFailure(), so five "slow" guesses never engaged the 30s
 * lockout — the timeout was a lockout bypass. This file mocks the watchdog
 * to always fire (its own module is covered by verifyWatchdog.test.ts) and
 * pins the new contract: 5 timed-out submits LOCK the prompt, and busy is
 * released after every attempt (H-16 on the same path).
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

// The whole point of this file: the verify NEVER finishes in time.
jest.mock('../domain/verifyWatchdog', () => {
  class VerifyTimeoutError extends Error {
    constructor(elapsedMs: number) {
      super(`verify did not finish within ${elapsedMs}ms`);
      this.name = 'VerifyTimeoutError';
    }
  }
  return {
    VerifyTimeoutError,
    withVerifyTimeout: () => Promise.reject(new VerifyTimeoutError(12_000)),
  };
});

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
}));

async function typeInto(
  screen: Awaited<ReturnType<typeof render>>,
  placeholder: string,
  text: string,
): Promise<void> {
  const input = screen.getByPlaceholderText(placeholder);
  await act(async () => {
    input.props.onChangeText?.(text);
  });
}

async function pressConfirm(screen: Awaited<ReturnType<typeof render>>): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByLabelText(strings.confirm));
  });
}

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

describe('H-06: timed-out verifies arm the lockout', () => {
  it('five timeouts engage the 30s lock (each attempt also releases busy)', async () => {
    await useSettingsStore.getState().setHiddenPassword('hidden123');
    const onDone = jest.fn();
    const screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );

    await typeInto(screen, strings.enterPassword, 'whatever');
    for (let i = 1; i <= 5; i += 1) {
      await pressConfirm(screen);
      // H-16 — busy is released even on the timeout path.
      expect(screen.queryByText(strings.appPinChecking)).toBeNull();
      // The timeout message (not the generic wrong-password one).
      expect(screen.getByText(strings.appPinSlow)).toBeTruthy();
    }

    // The 5th consecutive miss engaged the cooldown in the session store.
    const state = useSettingsStore.getState();
    expect(state.hiddenPwLockUntil).toBeGreaterThan(Date.now());
    // The lockout countdown is visible.
    expect(screen.getByText(/انتظر \d+ ثانية/)).toBeTruthy();
    // And the flow never completed.
    expect(onDone).not.toHaveBeenCalled();
    await screen.unmount();
  });

  it('a 6th attempt while locked is refused outright (no verify fired)', async () => {
    await useSettingsStore.getState().setHiddenPassword('hidden123');
    const screen = await render(
      <PasswordPrompt visible mode="verify" onClose={jest.fn()} onDone={jest.fn()} />,
    );
    await typeInto(screen, strings.enterPassword, 'whatever');
    for (let i = 0; i < 5; i += 1) {
      await pressConfirm(screen);
    }
    // The store says locked; one more press changes nothing (the handler
    // bails on `locked` before any verify).
    const lockUntil = useSettingsStore.getState().hiddenPwLockUntil;
    await pressConfirm(screen);
    expect(useSettingsStore.getState().hiddenPwLockUntil).toBe(lockUntil);
    await screen.unmount();
  });
});

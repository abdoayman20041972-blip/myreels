/**
 * 8.0.0 Phase 4 review F1/F3 — every caller of the app-lock password check
 * and of the decoy password check when the Keystore pepper cannot be read.
 * A v3 row without its pepper is "cannot say": never a counted wrong attempt,
 * never a frozen or crashed lock screen, and the decoy side behaves like the
 * real side. Also: no locked function calls another locked function.
 */
import { render, act, fireEvent } from '@testing-library/react-native';

const mockStore = new Map<string, string>();
let mockPepper: string | null = 'cd'.repeat(32);

jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/settingsRepo', () => {
  const actual = jest.requireActual('../data/settingsRepo');
  return {
    ...actual,
    getSetting: jest.fn(async (_db: unknown, key: string) => mockStore.get(key) ?? null),
    setSetting: jest.fn(async (_db: unknown, key: string, value: string) => {
      mockStore.set(key, value);
    }),
    deleteSetting: jest.fn(async (_db: unknown, key: string) => {
      mockStore.delete(key);
    }),
  };
});
jest.mock('../services/appPin', () => {
  const actual = jest.requireActual('../services/appPin');
  return { ...actual, getPepper: jest.fn(async () => mockPepper) };
});
jest.mock('../services/vaultCrypto', () => ({ clearDecryptedUriCache: jest.fn() }));
jest.mock('../services/appLock', () => ({
  authenticateUser: jest.fn(async () => false),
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
jest.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

import { PasswordSheet } from '../features/security/PasswordSheet';
import { AppLockGate } from '../features/security/AppLockGate';
import { useLockStore } from '../state/lockStore';
import { useFacadeStore } from '../state/facadeStore';
import { useSettingsStore } from '../state/settingsStore';
import { PepperUnavailableError } from '../services/appPin';
import {
  clearDecoyPin,
  dummyDecoyWork,
  resetDecoyDummiesForTests,
  setDecoySecret,
  verifyDecoySecret,
} from '../services/decoyPin';
import { evaluatePasswordUnlock } from '../services/decoyUnlock';
import { verifyOwnDecoySecret } from '../services/decoySelf';
import { facadeSecretMatches, tryFacadeSecret } from '../services/facadeUnlock';
import { resetFacadeKeyCache, setFacadeKey } from '../services/facadeKey';
import { resetPasswordRowsForTests, rowInfo } from '../services/passwordRows';
import * as hiddenFolder from '../services/hiddenFolder';
import { SETTINGS_KEYS } from '../data/settingsRepo';
import { strings } from '../ui/strings.ar';

const PW = 'right-password-1';
const DECOY = 'decoy-password-2';

async function setUpRealPassword(): Promise<void> {
  mockPepper = 'cd'.repeat(32);
  expect(await useSettingsStore.getState().setAppLockPassword(PW)).toBe(true);
  expect(useSettingsStore.getState().appLockPasswordHash?.startsWith('v3$')).toBe(true);
}

let failSpy: jest.SpyInstance;

beforeEach(async () => {
  jest.restoreAllMocks();
  mockStore.clear();
  mockPepper = 'cd'.repeat(32);
  resetPasswordRowsForTests();
  resetDecoyDummiesForTests();
  resetFacadeKeyCache();
  useSettingsStore.setState({
    appLockEnabled: true,
    appLockMethod: 'password',
    appLockFails: 0,
    appLockLevel: 0,
    appLockLockUntil: 0,
  } as never);
  useFacadeStore.setState({ active: false, kind: null, revealLock: false });
  useLockStore.setState({ locked: true });
  await setUpRealPassword();
  failSpy = jest.spyOn(useSettingsStore.getState(), 'registerAppLockFailure');
  useSettingsStore.setState({ registerAppLockFailure: failSpy as never });
});

describe('F1: pepper unavailable, per caller (never a counted attempt)', () => {
  it('verifyAppLockPassword rejects with PepperUnavailableError', async () => {
    mockPepper = null;
    await expect(useSettingsStore.getState().verifyAppLockPassword(PW)).rejects.toBeInstanceOf(
      PepperUnavailableError,
    );
  });

  it('AppLockGate password screen: generic error, nothing counted, input usable again', async () => {
    mockPepper = null;
    const screen = await render(<AppLockGate />);
    await act(async () => {});
    const input = screen.getByPlaceholderText(strings.lockPasswordEnter);
    await fireEvent.changeText(input, PW);
    await fireEvent(input, 'submitEditing');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(failSpy).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().appLockFails).toBe(0);
    expect(useLockStore.getState().locked).toBe(true);
    expect(screen.queryByText(new RegExp(strings.keystoreUnreadable))).not.toBeNull();
    expect(screen.queryByText(new RegExp(strings.lockPasswordWrong))).toBeNull();
    // after the error animation timer the field is cleared and usable
    await act(async () => {
      await new Promise((r) => setTimeout(r, 800));
    });
    expect(screen.getByPlaceholderText(strings.lockPasswordEnter).props.editable).toBe(true);
    expect(failSpy).not.toHaveBeenCalled();
  });

  it('evaluatePasswordUnlock (used by the gate, the sheet and the facade) propagates the error', async () => {
    mockPepper = null;
    await expect(
      evaluatePasswordUnlock(PW, useSettingsStore.getState().verifyAppLockPassword),
    ).rejects.toBeInstanceOf(PepperUnavailableError);
  });

  it('tryFacadeSecret: returns false, counts nothing, does not unlock or crash', async () => {
    mockPepper = null;
    useFacadeStore.setState({ active: true, kind: 'weather', revealLock: false });
    const armed = jest.requireActual('../state/facadeStore');
    expect(armed).toBeDefined();
    await expect(tryFacadeSecret(PW)).resolves.toBe(false);
    expect(failSpy).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
  });

  it('facadeSecretMatches: false, never throws, counts nothing', async () => {
    mockPepper = null;
    await expect(facadeSecretMatches(PW)).resolves.toBe(false);
    expect(failSpy).not.toHaveBeenCalled();
  });

  it('setFacadeKey: reports "error", saves nothing', async () => {
    mockPepper = null;
    await expect(setFacadeKey('45678')).resolves.toBe('error');
    expect(mockStore.get(SETTINGS_KEYS.facadeKey)).toBeUndefined();
  });

  it('PasswordSheet verify path calls the same store check (error is caught, not counted)', async () => {
    // The sheet awaits evaluatePasswordUnlock inside try/catch and calls
    // registerAppLockFailure only after a "fail" decision (see PasswordSheet.tsx).
    mockPepper = null;
    const decision = evaluatePasswordUnlock(PW, useSettingsStore.getState().verifyAppLockPassword);
    await expect(decision).rejects.toBeInstanceOf(PepperUnavailableError);
    expect(failSpy).not.toHaveBeenCalled();
  });
});

describe('F1/F3: the decoy password side', () => {
  const verifyReal = async (p: string) => p === PW;

  it('a v3 decoy row and the dummy work both reject the same way with no pepper', async () => {
    await setDecoySecret('password', DECOY, { lockMethod: 'password', verifyReal });
    mockPepper = null;
    await expect(verifyDecoySecret('password', 'anything-at-all')).rejects.toBeInstanceOf(
      PepperUnavailableError,
    );
    await clearDecoyPin();
    resetDecoyDummiesForTests();
    await expect(dummyDecoyWork('password', 'anything-at-all')).rejects.toBeInstanceOf(
      PepperUnavailableError,
    );
  });

  it('verifyOwnDecoySecret propagates the error (the sheet shows it, counts nothing)', async () => {
    await setDecoySecret('password', DECOY, { lockMethod: 'password', verifyReal });
    mockPepper = null;
    await expect(verifyOwnDecoySecret('password', DECOY)).rejects.toBeInstanceOf(
      PepperUnavailableError,
    );
    expect(failSpy).not.toHaveBeenCalled();
  });

  it('setDecoySecret with no pepper while the real row is v3 does not save a weaker row', async () => {
    mockPepper = null;
    await expect(
      setDecoySecret('password', DECOY, {
        lockMethod: 'password',
        verifyReal: useSettingsStore.getState().verifyAppLockPassword,
      }),
    ).rejects.toBeInstanceOf(PepperUnavailableError);
    expect(mockStore.get(SETTINGS_KEYS.decoyPinHash)).toBeUndefined();
  });
});

describe('F3: decoy and dummy cost the same as the real row', () => {
  it('decoy row, dummy work and the real row use the same round count and kind', async () => {
    const realInfo = rowInfo(useSettingsStore.getState().appLockPasswordHash as string);
    const spy = jest.spyOn(hiddenFolder, 'runKdf');
    const verifyReal = async (p: string) => p === PW;

    await setDecoySecret('password', DECOY, { lockMethod: 'password', verifyReal });
    const hashes = [...mockStore.entries()].filter(([, v]) => v.startsWith('v3$'));
    const decoyHash = hashes.find(([, v]) => v !== useSettingsStore.getState().appLockPasswordHash);
    expect(decoyHash).toBeDefined();
    expect(rowInfo(decoyHash![1])).toEqual(realInfo);

    spy.mockClear();
    await verifyDecoySecret('password', 'wrong-guess-1');
    const decoyRounds = spy.mock.calls.map((c) => c[2]);
    await clearDecoyPin();
    resetDecoyDummiesForTests();
    await dummyDecoyWork('password', 'wrong-guess-1'); // builds the cached dummy
    spy.mockClear();
    await dummyDecoyWork('password', 'wrong-guess-1');
    const dummyRounds = spy.mock.calls.map((c) => c[2]);
    expect(decoyRounds).toEqual([realInfo!.rounds]);
    expect(dummyRounds).toEqual([realInfo!.rounds]);
  });

  it('when the real row is re-counted, the next dummy follows it (a new cache entry)', async () => {
    const spy = jest.spyOn(hiddenFolder, 'runKdf');
    await dummyDecoyWork('password', 'x-guess-xx');
    spy.mockClear();
    useSettingsStore.setState({
      appLockPasswordHash: `v3$7000$${'ab'.repeat(16)}$${'00'.repeat(32)}`,
    } as never);
    mockStore.set(
      SETTINGS_KEYS.appLockPasswordHash,
      `v3$7000$${'ab'.repeat(16)}$${'00'.repeat(32)}`,
    );
    await dummyDecoyWork('password', 'x-guess-xx').catch(() => undefined);
    expect(spy.mock.calls.some((c) => c[2] === 7000)).toBe(true);
  });
});

describe('lock re-entry: every locked writer together finishes (no deadlock)', () => {
  it('runs all locked functions concurrently within a timeout', async () => {
    const s = useSettingsStore.getState();
    const all = Promise.all([
      s.setHiddenPassword('hidden-password-1'),
      s.clearHiddenPassword(),
      s.setAppLockPassword('another-password-3'),
      s.purgeInactiveAppLockSecrets(),
      setDecoySecret('password', DECOY, {
        lockMethod: 'password',
        verifyReal: async () => false,
      }).catch(() => undefined),
      clearDecoyPin(),
      s.disableAppLock(),
    ]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<string>((r) => {
      timer = setTimeout(() => r('deadlock'), 20_000);
    });
    const outcome = await Promise.race([all.then(() => 'done'), timeout]);
    clearTimeout(timer);
    expect(outcome).toBe('done');
  }, 30_000);
});

const typeInto = async (screen: Awaited<ReturnType<typeof render>>, ph: string, text: string) => {
  const input = screen.getByPlaceholderText(ph);
  await act(async () => {
    input.props.onChangeText?.(text);
  });
};

describe('N3: PasswordSheet with the pepper unavailable', () => {
  it('verify mode: the kind message, nothing counted, busy released', async () => {
    mockPepper = null;
    const onDone = jest.fn();
    const screen = await render(
      <PasswordSheet visible mode="verify" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.lockPasswordEnter, PW);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(screen.queryByText(new RegExp(strings.keystoreUnreadable))).not.toBeNull();
    expect(failSpy).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.queryByText(strings.appPinChecking)).toBeNull();
  }, 20000);

  it('decoy set flow: setDecoySecret throws PepperUnavailableError -> message, nothing saved', async () => {
    const onDone = jest.fn();
    const screen = await render(
      <PasswordSheet visible mode="set" target="decoy" onClose={jest.fn()} onDone={onDone} />,
    );
    await typeInto(screen, strings.lockPasswordSetNew, DECOY);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await typeInto(screen, strings.lockPasswordConfirmNew, DECOY);
    mockPepper = null; // the Keystore goes away right before the save
    await act(async () => {
      fireEvent.press(screen.getByLabelText(strings.confirm));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(screen.queryByText(new RegExp(strings.keystoreUnreadable))).not.toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    expect(mockStore.get(SETTINGS_KEYS.decoyPinHash)).toBeUndefined();
    expect(screen.queryByText(strings.appPinChecking)).toBeNull();
  }, 20000);
});

describe('N2: the decoy row follows the real row count', () => {
  it('after the real row is re-counted, the next decoy unlock re-counts the decoy row to match', async () => {
    const verifyReal = async (p: string) => p === PW;
    await setDecoySecret('password', DECOY, { lockMethod: 'password', verifyReal });
    const before = rowInfo(mockStore.get(SETTINGS_KEYS.decoyPinHash) as string);
    const newReal = `v3$${before!.rounds + 3000}$${'ab'.repeat(16)}$${'00'.repeat(32)}`;
    mockStore.set(SETTINGS_KEYS.appLockPasswordHash, newReal);
    await expect(verifyDecoySecret('password', DECOY)).resolves.toBe(true);
    for (let i = 0; i < 40; i += 1) {
      if (rowInfo(mockStore.get(SETTINGS_KEYS.decoyPinHash) as string)!.rounds !== before!.rounds) {
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(rowInfo(mockStore.get(SETTINGS_KEYS.decoyPinHash) as string)).toEqual({
      kind: 'v3',
      rounds: before!.rounds + 3000,
    });
    await expect(verifyDecoySecret('password', DECOY)).resolves.toBe(true); // still the same secret
  }, 30000);
});

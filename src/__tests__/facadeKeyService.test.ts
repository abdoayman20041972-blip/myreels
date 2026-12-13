const mockEval = jest.fn();
const mockLeave = jest.fn(async () => undefined);
const mockEnter = jest.fn(async () => undefined);
jest.mock('../services/decoyUnlock', () => ({
  evaluatePinUnlock: (...a: unknown[]) => mockEval(...a),
  evaluatePasswordUnlock: (...a: unknown[]) => mockEval(...a),
}));
jest.mock('../services/decoySession', () => ({
  enterDecoySession: () => mockEnter(),
  leaveDecoySession: () => mockLeave(),
}));
const mockRegister = jest.fn(() => ({ lockedUntil: 0 }));
const mockReset = jest.fn();
let mockSettings: Record<string, unknown> = {};
jest.mock('../state/settingsStore', () => ({
  useSettingsStore: { getState: () => mockSettings },
}));

import { FACADE_ARM_WINDOW_MS } from '../domain/facadeArm';
import { facadeSecretMatches, tryFacadeSecret } from '../services/facadeUnlock';
import { consumeFacadeKey, facadeKeyArmed, useFacadeStore } from '../state/facadeStore';
import { useLockStore } from '../state/lockStore';

const arm = (): void => useFacadeStore.getState().armKey(Date.now());

function setup(method: 'pin' | 'password' | 'pattern' = 'pin'): void {
  jest.clearAllMocks();
  mockSettings = {
    appLockMethod: method,
    appLockLockUntil: 0,
    verifyAppLockPin: jest.fn(),
    verifyAppLockPassword: jest.fn(),
    registerAppLockFailure: mockRegister,
    resetAppLockFailures: mockReset,
  };
  useLockStore.getState().setLocked(true);
  useFacadeStore.getState().engage('notes');
}

describe('123 key: typed secret', () => {
  beforeEach(() => setup('pin'));

  it('unarmed: the real PIN does nothing at all (no check, no count, no unlock)', async () => {
    mockEval.mockResolvedValue('real');
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
    expect(mockRegister).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
    expect(useFacadeStore.getState().active).toBe(true);
  });

  it('unarmed: the decoy PIN does nothing either', async () => {
    mockEval.mockResolvedValue('decoy');
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEnter).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
  });

  it('armed: the real PIN opens and the key is gone', async () => {
    mockEval.mockResolvedValue('real');
    arm();
    expect(await tryFacadeSecret('1234')).toBe(true);
    expect(useLockStore.getState().locked).toBe(false);
    expect(facadeKeyArmed()).toBe(false);
  });

  it('armed: the decoy PIN opens the decoy session', async () => {
    mockEval.mockResolvedValue('decoy');
    arm();
    expect(await tryFacadeSecret('1234')).toBe(true);
    expect(mockEnter).toHaveBeenCalledTimes(1);
    expect(mockLeave).not.toHaveBeenCalled();
  });

  it('one try per key: a wrong PIN counts once and spends the key', async () => {
    mockEval.mockResolvedValue('fail');
    arm();
    expect(await tryFacadeSecret('9999')).toBe(false);
    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(facadeKeyArmed()).toBe(false);
    // the right PIN right after, without a new key, is a no-op
    mockEval.mockResolvedValue('real');
    mockEval.mockClear();
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
  });

  it('two parallel tries on one key: only one is checked', async () => {
    mockEval.mockResolvedValue('fail');
    arm();
    await Promise.all([tryFacadeSecret('1111'), tryFacadeSecret('2222')]);
    expect(mockEval).toHaveBeenCalledTimes(1);
    expect(mockRegister).toHaveBeenCalledTimes(1);
  });

  it('the key expires after 60 s', async () => {
    mockEval.mockResolvedValue('real');
    useFacadeStore.setState({ keyUntil: Date.now() - 1 });
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
    const t0 = 1_000_000;
    useFacadeStore.getState().armKey(t0);
    expect(facadeKeyArmed(t0 + FACADE_ARM_WINDOW_MS - 1)).toBe(true);
    expect(facadeKeyArmed(t0 + FACADE_ARM_WINDOW_MS)).toBe(false);
  });

  it('leaving the app (the facade engages again) clears the key', async () => {
    arm();
    useFacadeStore.getState().engage('notes');
    expect(facadeKeyArmed()).toBe(false);
    mockEval.mockResolvedValue('real');
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
  });

  it('dismissing the facade clears the key', () => {
    arm();
    useFacadeStore.getState().dismiss();
    expect(facadeKeyArmed()).toBe(false);
  });

  it('cooldown: armed, nothing is checked or counted, and the key is NOT spent', async () => {
    mockSettings.appLockLockUntil = Date.now() + 60_000;
    arm();
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
    expect(mockRegister).not.toHaveBeenCalled();
    expect(facadeKeyArmed()).toBe(true);
  });

  it('a non-secret text (not 4 digits) does not spend the key', async () => {
    arm();
    expect(await tryFacadeSecret('12+3')).toBe(false);
    expect(facadeKeyArmed()).toBe(true);
  });

  it('an unverifiable check spends the key, counts nothing, opens nothing', async () => {
    mockEval.mockRejectedValue(new Error('pepper'));
    arm();
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockRegister).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
    expect(facadeKeyArmed()).toBe(false);
  });

  it('pattern lock has no typed secret and never spends the key', async () => {
    mockSettings.appLockMethod = 'pattern';
    arm();
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(facadeKeyArmed()).toBe(true);
  });
});

describe('123 key: long press path', () => {
  beforeEach(() => setup('pattern'));

  it('consumeFacadeKey: false unarmed, true once when armed, then false', () => {
    expect(consumeFacadeKey()).toBe(false);
    arm();
    expect(consumeFacadeKey()).toBe(true);
    expect(consumeFacadeKey()).toBe(false);
  });

  it('a spent attempt (any consume) leaves no key behind', () => {
    arm();
    consumeFacadeKey();
    expect(useFacadeStore.getState().keyUntil).toBe(0);
  });
});

describe('facadeSecretMatches (local probe that counts a wrong try)', () => {
  beforeEach(() => setup('password'));

  it('real and decoy match without counting; a wrong secret counts one failure', async () => {
    arm();
    mockEval.mockResolvedValue('real');
    expect(await facadeSecretMatches('realsecret1')).toBe(true);
    mockEval.mockResolvedValue('decoy');
    expect(await facadeSecretMatches('decoysecret1')).toBe(true);
    expect(mockRegister).not.toHaveBeenCalled();
    mockEval.mockResolvedValue('fail');
    expect(await facadeSecretMatches('Alexandria')).toBe(false);
    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockEnter).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
    expect(facadeKeyArmed()).toBe(true);
  });

  it('cooldown or an error: false', async () => {
    mockSettings.appLockLockUntil = Date.now() + 60_000;
    mockEval.mockResolvedValue('real');
    expect(await facadeSecretMatches('realsecret1')).toBe(false);
    mockSettings.appLockLockUntil = 0;
    mockEval.mockRejectedValue(new Error('x'));
    expect(await facadeSecretMatches('realsecret1')).toBe(false);
  });
});

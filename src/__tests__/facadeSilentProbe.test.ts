const mockEval = jest.fn();
jest.mock('../services/decoyUnlock', () => ({
  evaluatePinUnlock: (...a: unknown[]) => mockEval(...a),
  evaluatePasswordUnlock: (...a: unknown[]) => mockEval(...a),
}));
const mockEnter = jest.fn(async () => undefined);
const mockLeave = jest.fn(async () => undefined);
jest.mock('../services/decoySession', () => ({
  enterDecoySession: () => mockEnter(),
  leaveDecoySession: () => mockLeave(),
}));
const mockRegister = jest.fn(() => ({ lockedUntil: 0 }));
let mockSettings: Record<string, unknown> = {};
jest.mock('../state/settingsStore', () => ({
  useSettingsStore: { getState: () => mockSettings },
}));

import { citySearchIsPasswordProbe, citySearchIsSecretShaped } from '../domain/facadeWeather';
import { tryFacadeSecret } from '../services/facadeUnlock';
import { useFacadeStore } from '../state/facadeStore';
import { useLockStore } from '../state/lockStore';

beforeEach(() => {
  jest.clearAllMocks();
  mockSettings = {
    appLockMethod: 'password',
    appLockLockUntil: 0,
    verifyAppLockPin: jest.fn(),
    verifyAppLockPassword: jest.fn(),
    registerAppLockFailure: mockRegister,
    resetAppLockFailures: jest.fn(),
  };
  useLockStore.getState().setLocked(true);
  useFacadeStore.getState().engage('weather');
  useFacadeStore.getState().armKey(Date.now()); // the 123 key
});

describe('weather password probe', () => {
  it('shape: only a password lock, 8 to 64 chars after trim', () => {
    expect(citySearchIsPasswordProbe('password', 'Alexandria')).toBe(true);
    expect(citySearchIsPasswordProbe('password', ' short ')).toBe(false);
    expect(citySearchIsPasswordProbe('password', 'x'.repeat(65))).toBe(false);
    expect(citySearchIsPasswordProbe('pin', 'Alexandria')).toBe(false);
    expect(citySearchIsPasswordProbe('pattern', 'Alexandria')).toBe(false);
    expect(citySearchIsSecretShaped('password', 'Alexandria')).toBe(false);
  });

  it('real match unlocks (no search follows: it resolves true)', async () => {
    mockEval.mockResolvedValue('real');
    expect(await tryFacadeSecret('realsecret1', { countFailure: false })).toBe(true);
    expect(useLockStore.getState().locked).toBe(false);
    expect(mockLeave).toHaveBeenCalled();
  });

  it('decoy match opens the decoy session', async () => {
    mockEval.mockResolvedValue('decoy');
    expect(await tryFacadeSecret('decoysecret1', { countFailure: false })).toBe(true);
    expect(mockEnter).toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(false);
  });

  it('mismatch is uncounted and stays locked (continues as a city search)', async () => {
    mockEval.mockResolvedValue('fail');
    expect(await tryFacadeSecret('Alexandria', { countFailure: false })).toBe(false);
    expect(mockRegister).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
  });

  it('a normal (counted) wrong secret still counts', async () => {
    mockEval.mockResolvedValue('fail');
    expect(await tryFacadeSecret('wrongsecret1')).toBe(false);
    expect(mockRegister).toHaveBeenCalledTimes(1);
  });

  it('cooldown: nothing is checked, even silently', async () => {
    mockSettings.appLockLockUntil = Date.now() + 60_000;
    expect(await tryFacadeSecret('realsecret1', { countFailure: false })).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
  });
});

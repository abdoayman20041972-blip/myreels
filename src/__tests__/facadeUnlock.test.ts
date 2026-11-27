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

import { tryFacadeSecret } from '../services/facadeUnlock';
import { useFacadeStore } from '../state/facadeStore';
import { useLockStore } from '../state/lockStore';

beforeEach(() => {
  jest.clearAllMocks();
  mockSettings = {
    appLockMethod: 'pin',
    appLockLockUntil: 0,
    verifyAppLockPin: jest.fn(),
    verifyAppLockPassword: jest.fn(),
    registerAppLockFailure: mockRegister,
    resetAppLockFailures: mockReset,
  };
  useLockStore.getState().setLocked(true);
  useFacadeStore.getState().engage('calculator');
  useFacadeStore.getState().armKey(Date.now()); // the 123 key
});

describe('tryFacadeSecret', () => {
  it('real secret: lifts the shared lock and the facade, resets the counter', async () => {
    mockEval.mockResolvedValue('real');
    expect(await tryFacadeSecret('1234')).toBe(true);
    expect(useLockStore.getState().locked).toBe(false);
    expect(useFacadeStore.getState().active).toBe(false);
    expect(mockLeave).toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalled();
  });
  it('decoy secret opens the decoy session the same way', async () => {
    mockEval.mockResolvedValue('decoy');
    expect(await tryFacadeSecret('1234')).toBe(true);
    expect(mockEnter).toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(false);
  });
  it('wrong candidate: counts one failure, stays silently on the facade', async () => {
    mockEval.mockResolvedValue('fail');
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(useLockStore.getState().locked).toBe(true);
    expect(useFacadeStore.getState().active).toBe(true);
  });
  it('non-candidate text never reaches the lock or the counter', async () => {
    expect(await tryFacadeSecret('12+3')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
    expect(mockRegister).not.toHaveBeenCalled();
  });
  it('during a cooldown nothing is checked or counted', async () => {
    mockSettings.appLockLockUntil = Date.now() + 60000;
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
    expect(mockRegister).not.toHaveBeenCalled();
  });
  it('an unverifiable check (error) counts nothing and does not open', async () => {
    mockEval.mockRejectedValue(new Error('pepper'));
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockRegister).not.toHaveBeenCalled();
    expect(useLockStore.getState().locked).toBe(true);
  });
  it('pattern lock has no typed secret', async () => {
    mockSettings.appLockMethod = 'pattern';
    expect(await tryFacadeSecret('1234')).toBe(false);
    expect(mockEval).not.toHaveBeenCalled();
  });
});

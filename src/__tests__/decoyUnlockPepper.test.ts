/**
 * The decoy check runs AFTER the real one on every unlock. When the real
 * secret already matched, a momentarily unreachable Keystore (a pin2$
 * decoy row cannot be verified without its pepper) must not strand the
 * owner behind a secret that just verified fine. When the real check
 * failed, the same error still propagates: an unverifiable answer is an
 * error, never a counted wrong attempt (7.1.29).
 */
jest.mock('../services/decoyPin', () => ({
  getDecoyKind: jest.fn(async () => 'pin'),
  verifyDecoySecret: jest.fn(async () => {
    const { PepperUnavailableError } = jest.requireActual('../services/appPin');
    throw new PepperUnavailableError();
  }),
  dummyDecoyWork: jest.fn(async () => {
    const { PepperUnavailableError } = jest.requireActual('../services/appPin');
    throw new PepperUnavailableError();
  }),
  setDecoySecret: jest.fn(),
  setDecoyPin: jest.fn(),
  clearDecoyPin: jest.fn(),
  hasDecoyPin: jest.fn(async () => true),
  verifyDecoyPin: jest.fn(async () => false),
  warmDecoyDummies: jest.fn(async () => undefined),
  resetDecoyDummiesForTests: jest.fn(),
}));

import { PepperUnavailableError } from '../services/appPin';
import { evaluatePinUnlock } from '../services/decoyUnlock';

describe('evaluateUnlock vs an unreachable Keystore pepper', () => {
  it('a REAL secret that verified still unlocks when the decoy check cannot run', async () => {
    await expect(evaluatePinUnlock('1111', async () => true)).resolves.toBe('real');
  });

  it('a FAILED real verify propagates the pepper error (never a wrong-attempt count)', async () => {
    await expect(evaluatePinUnlock('9999', async () => false)).rejects.toBeInstanceOf(
      PepperUnavailableError,
    );
  });
});

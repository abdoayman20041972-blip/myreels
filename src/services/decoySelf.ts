import { setDecoySecret, verifyDecoySecret } from './decoyPin';
import type { DecoyKind, DecoySecretCheck } from '../domain/decoy';

/**
 * Settings INSIDE a decoy session: the decoy user may check and change the
 * DECOY secret only. Nothing here reads, verifies against or writes the real
 * secret or the real lockout counter:
 *  - the "current secret" is checked against the decoy row;
 *  - the new secret is saved WITHOUT comparing it to the real one. A "same as
 *    the real secret" refusal would be an oracle that confirms a guessed real
 *    secret to whoever sits in the decoy session. (If it happens to equal the
 *    real one, the lock screen still treats it as the real secret: harmless.)
 */
export function verifyOwnDecoySecret(kind: DecoyKind, secret: string): Promise<boolean> {
  return verifyDecoySecret(kind, secret);
}

export function saveOwnDecoySecret(kind: DecoyKind, secret: string): Promise<DecoySecretCheck> {
  return setDecoySecret(kind, secret, { lockMethod: kind, verifyReal: async () => false });
}

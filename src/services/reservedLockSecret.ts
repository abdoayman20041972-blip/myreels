import { isReservedLockSecret } from '../domain/facadeArm';
import { isFacadeKey } from './facadeKey';

/**
 * L3 (review) — may this text become a lock secret? Not if it would collide
 * with the facade entry: the literal arm text («123») or the LIVE entry key
 * (a custom key of 3 to 8 digits, only stored as a salted hash, so it can
 * only be compared through isFacadeKey). Typed inside a notes/weather/
 * calculator facade it would arm the entry instead of unlocking, and the
 * user would lock themselves out of the direct entry.
 *
 * Async because the key is read from storage. Callers check it BEFORE the
 * secret is saved, for every target (real, decoy, decoy-self).
 */
export async function isReservedLockSecretLive(secret: string): Promise<boolean> {
  if (isReservedLockSecret(secret)) {
    return true;
  }
  return isFacadeKey(secret);
}

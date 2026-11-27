import { secretCandidate } from '../domain/facadeSecret';
import { pwLockRemainingFromNow } from '../domain/vaultCrypto';
import { withVerifyTimeout } from '../domain/verifyWatchdog';
import { consumeFacadeKey, useFacadeStore } from '../state/facadeStore';
import { useLockStore } from '../state/lockStore';
import { useSettingsStore } from '../state/settingsStore';
import { appendErrorLog } from '../ui/errorLog';
import { toError } from '../domain/toError';
import { enterDecoySession, leaveDecoySession } from './decoySession';
import { evaluatePasswordUnlock, evaluatePinUnlock } from './decoyUnlock';

/**
 * Tries a typed secret from inside a facade. Resolves true ONLY when it
 * opened the real app (or the decoy session). Everything else resolves
 * false with NO visible effect: no haptic, no toast, no message.
 *
 * It only calls the same checks the lock screen uses; it never reads or
 * resets the lock secrets. Wrong candidates feed the SAME shared failure
 * counter; during a cooldown nothing is checked and nothing is shown.
 */
export async function tryFacadeSecret(
  text: string,
  opts: { countFailure?: boolean } = {},
): Promise<boolean> {
  const settings = useSettingsStore.getState();
  const method = settings.appLockMethod;
  const secret = secretCandidate(method, text);
  if (secret == null) {
    return false;
  }
  if (pwLockRemainingFromNow(settings.appLockLockUntil) > 0) {
    return false;
  }
  // The 123 key must be armed, and it is spent by this try (one try per key,
  // right or wrong). Unarmed: a silent no-op, nothing verified or counted.
  if (!consumeFacadeKey()) {
    return false;
  }
  try {
    const decision =
      method === 'pin'
        ? await evaluatePinUnlock(secret, settings.verifyAppLockPin, withVerifyTimeout)
        : await evaluatePasswordUnlock(secret, settings.verifyAppLockPassword, withVerifyTimeout);
    if (decision === 'fail') {
      // A silent probe (weather search of 8+ chars) may be an ordinary city
      // name: a mismatch there is not a wrong attempt.
      if (opts.countFailure !== false) {
        settings.registerAppLockFailure();
      }
      return false;
    }
    settings.resetAppLockFailures();
    if (decision === 'decoy') {
      await enterDecoySession();
    } else {
      await leaveDecoySession();
    }
    // One shared lock: lifting it clears the lock gate too (no double gate).
    useLockStore.getState().setLocked(false);
    useFacadeStore.getState().dismiss();
    return true;
  } catch (error) {
    // Unverifiable is not a wrong attempt: log it, count nothing.
    appendErrorLog({ message: `[facade] ${toError(error).message}`, at: Date.now() });
    return false;
  }
}

/**
 * Side-effect-free check: would this typed text be the lock secret? Used by
 * the weather box so a real password typed WITHOUT the key is swallowed
 * locally instead of being sent to the city search. Never opens anything,
 * never counts a failure, never spends the key. False during a cooldown or
 * when it cannot verify.
 */
export async function facadeSecretMatches(text: string): Promise<boolean> {
  const settings = useSettingsStore.getState();
  const method = settings.appLockMethod;
  const secret = secretCandidate(method, text);
  if (secret == null || pwLockRemainingFromNow(settings.appLockLockUntil) > 0) {
    return false;
  }
  try {
    const decision =
      method === 'pin'
        ? await evaluatePinUnlock(secret, settings.verifyAppLockPin, withVerifyTimeout)
        : await evaluatePasswordUnlock(secret, settings.verifyAppLockPassword, withVerifyTimeout);
    return decision !== 'fail';
  } catch {
    return false;
  }
}

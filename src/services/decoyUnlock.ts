import { decideUnlock, type DecoyKind, type UnlockDecision } from '../domain/decoy';
import { encodePattern, isValidPattern } from '../domain/lockMethods';
import { PepperUnavailableError } from './appPin';
import { dummyDecoyWork, getDecoyKind, verifyDecoySecret } from './decoyPin';

/**
 * Prompt 5 — what a secret typed on the lock screen means. BOTH checks always
 * run (real, then decoy or same-cost dummy work when none is set) so the
 * time taken is the same for real / decoy / wrong and with or without a
 * decoy. The REAL secret wins when both match. `guard` wraps each step (the
 * screen passes its 12s watchdog). A 'fail' feeds the SAME lockout counter.
 */
async function evaluateUnlock(
  kind: DecoyKind,
  secret: string,
  verifyReal: () => Promise<boolean>,
  guard: <T>(p: Promise<T>) => Promise<T> = (p) => p,
): Promise<UnlockDecision> {
  const realOk = await guard(verifyReal());
  const configured = (await getDecoyKind()) === kind;
  let decoyOk = false;
  try {
    if (configured) {
      decoyOk = await guard(verifyDecoySecret(kind, secret));
    } else {
      await guard(dummyDecoyWork(kind, secret));
    }
  } catch (error) {
    // The REAL secret already matched: a momentarily unreachable Keystore
    // (a pin2$ decoy/dummy row cannot be verified without its pepper) must
    // not strand the owner behind a PIN that just verified fine. When the
    // real check failed the error still propagates — an unverifiable answer
    // is an error, never a counted wrong attempt (7.1.29).
    if (!(realOk && error instanceof PepperUnavailableError)) {
      throw error;
    }
  }
  return decideUnlock({ realOk, decoyConfigured: configured, decoyOk });
}

export function evaluatePinUnlock(
  pin: string,
  verifyReal: (pin: string) => Promise<boolean>,
  guard: <T>(p: Promise<T>) => Promise<T> = (p) => p,
): Promise<UnlockDecision> {
  return evaluateUnlock('pin', pin, () => verifyReal(pin), guard);
}

export function evaluatePasswordUnlock(
  pw: string,
  verifyReal: (pw: string) => Promise<boolean>,
  guard: <T>(p: Promise<T>) => Promise<T> = (p) => p,
): Promise<UnlockDecision> {
  // setAppLockPassword stores the TRIMMED secret: real and decoy both see the same trimmed text.
  const trimmed = pw.trim();
  return evaluateUnlock('password', trimmed, () => verifyReal(trimmed), guard);
}

export function evaluatePatternUnlock(
  dots: number[],
  verifyReal: (dots: number[]) => Promise<boolean>,
  guard: <T>(p: Promise<T>) => Promise<T> = (p) => p,
): Promise<UnlockDecision> {
  const secret = isValidPattern(dots) ? encodePattern(dots) : '';
  return evaluateUnlock('pattern', secret, () => verifyReal(dots), guard);
}

/** Biometric unlock: the DECOY session when a decoy of the lock's method is set. */
export async function biometricOpensDecoy(lockMethod: string | null): Promise<boolean> {
  const kind = await getDecoyKind();
  return kind != null && kind === lockMethod;
}

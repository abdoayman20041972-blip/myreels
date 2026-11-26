/**
 * Prompt 5 — decoy PIN rules (pure logic).
 *
 * A second PIN opens the SAME app with everything app-private hidden:
 * app-only videos (is_private = 1) and hidden-folder videos (is_hidden = 1).
 * Public content works as usual.
 */

export type UnlockDecision = 'real' | 'decoy' | 'fail';

/**
 * The REAL PIN always wins: it is checked first, so a decoy equal to the real
 * PIN (which setup refuses anyway) could never lock the owner out of the real
 * content. The decoy only counts when it is configured.
 */
export function decideUnlock(input: {
  realOk: boolean;
  decoyConfigured: boolean;
  decoyOk: boolean;
}): UnlockDecision {
  if (input.realOk) {
    return 'real';
  }
  if (input.decoyConfigured && input.decoyOk) {
    return 'decoy';
  }
  return 'fail';
}

type Maskable = { is_private: 0 | 1; is_hidden: 0 | 1 };

/** Must this row stay invisible in a decoy session? */
export function isHiddenInDecoy(row: Maskable): boolean {
  return row.is_private === 1 || row.is_hidden === 1;
}

/** Rows a session may see. With decoy OFF the same array comes back. */
export function visibleRows<T extends Maskable>(rows: readonly T[], decoyActive: boolean): T[] {
  return decoyActive ? rows.filter((r) => !isHiddenInDecoy(r)) : [...rows];
}

export const DECOY_PIN_LENGTH = 4;

export type DecoySetupCheck = 'ok' | 'bad-format' | 'same-as-real' | 'needs-pin-lock';

/** Setup rules: exactly 4 digits, never equal to the real PIN, PIN lock only. */
export function checkDecoySetup(input: {
  pin: string;
  lockMethod: string | null;
  equalsRealPin: boolean;
}): DecoySetupCheck {
  if (input.lockMethod !== 'pin') {
    return 'needs-pin-lock';
  }
  if (!/^\d{4}$/.test(input.pin)) {
    return 'bad-format';
  }
  return input.equalsRealPin ? 'same-as-real' : 'ok';
}

export type DecoyKind = 'pin' | 'password' | 'pattern';

export function asDecoyKind(method: string | null | undefined): DecoyKind | null {
  return method === 'pin' || method === 'password' || method === 'pattern' ? method : null;
}

export type DecoySecretCheck = 'ok' | 'bad-format' | 'same-as-real' | 'needs-matching-lock';

/**
 * Setup rules for any kind. `secret` is the normalized secret (PIN digits,
 * trimmed password, encoded pattern "0-4-8"). The decoy must use the SAME
 * method as the lock, and may never equal the real secret.
 */
export function checkDecoySecret(input: {
  kind: DecoyKind;
  secret: string;
  lockMethod: string | null;
  equalsReal: boolean;
}): DecoySecretCheck {
  if (input.lockMethod !== input.kind) {
    return 'needs-matching-lock';
  }
  const ok =
    input.kind === 'pin'
      ? /^\d{4}$/.test(input.secret)
      : input.kind === 'password'
        ? input.secret.length >= 8
        : /^[0-8](-[0-8]){3,8}$/.test(input.secret) &&
          new Set(input.secret.split('-')).size === input.secret.split('-').length;
  if (!ok) {
    return 'bad-format';
  }
  return input.equalsReal ? 'same-as-real' : 'ok';
}

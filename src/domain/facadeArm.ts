/**
 * Facade lock-screen entry (notes, weather): showing the REAL lock screen
 * takes a two-step sequence, never a bare long press. Step 1 types the arm
 * text in the facade's own field and saves/submits it; the facade swallows
 * it locally (no note kept, no network call). Step 2, within the window, is
 * the 1.5 s long press on the facade's icon. Pure rules, no I/O.
 *
 * Entering the app directly (the real secret typed and saved) is a separate
 * path and is not touched by this.
 */
export const FACADE_ARM_TEXT = '123';

/** How long the armed state lasts after step 1. */
export const FACADE_ARM_WINDOW_MS = 60_000;

/** True when the typed text is exactly the arm text (ignoring spaces). */
export function isFacadeArmText(text: string): boolean {
  return text.trim() === FACADE_ARM_TEXT;
}

/**
 * A lock secret that equals the facade arm text may NEVER be set: typing
 * the secret inside a notes/weather facade is exactly step 1 of the arm
 * sequence, so the facade would arm the hidden long press instead of
 * unlocking (and the user locks themselves out of the direct entry).
 * The length floors (password 8+, PIN exactly 4) already reject «123»
 * implicitly — this guard keeps the reservation explicit so a future spec
 * change cannot silently re-introduce the collision.
 */
export function isReservedLockSecret(secret: string): boolean {
  return isFacadeArmText(secret);
}

/** The armed-until timestamp for an arm made at `now`. */
export function facadeArmUntil(now: number): number {
  return now + FACADE_ARM_WINDOW_MS;
}

/** Whether a long press at `now` may reveal the lock screen. */
export function isFacadeArmed(armedUntil: number, now: number): boolean {
  return armedUntil > now;
}

/** Calculator facade key: the keys 1 2 3 then "=" (pressed once). */
export const FACADE_CALC_ARM_KEYS = '123';

/** Tracks the calculator keys since the last clear or "=". Returns the next
 *  sequence and, when this key is "=", the digits typed before it (the key
 *  candidate, checked against the stored entry key by the caller). */
export function calcArmStep(
  seq: string,
  key: string,
): { seq: string; candidate: string | null } {
  if (key === '=') {
    return { seq: '', candidate: /^[0-9]{3,8}$/.test(seq) ? seq : null };
  }
  if (key === 'C') {
    return { seq: '', candidate: null };
  }
  return { seq: seq + key, candidate: null };
}

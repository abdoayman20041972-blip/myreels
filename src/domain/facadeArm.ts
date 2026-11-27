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

/** Calculator facade step 1: the keys 1 3 × 1 2 then "=" (pressed once). */
export const FACADE_CALC_ARM_KEYS = '13*12';

/** Tracks the calculator keys since the last clear or "=". Returns the next
 *  sequence and whether this "=" completed the arm expression. */
export function calcArmStep(seq: string, key: string): { seq: string; armed: boolean } {
  if (key === '=') {
    return { seq: '', armed: seq === FACADE_CALC_ARM_KEYS };
  }
  if (key === 'C') {
    return { seq: '', armed: false };
  }
  return { seq: seq + key, armed: false };
}

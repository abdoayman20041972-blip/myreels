/**
 * Which typed text may be offered to the real lock check from inside a
 * facade. Anything else is ordinary use of the fake app and never touches the
 * lock or its failure counter. Pattern and biometric locks have no typed
 * secret: they open through the hidden long press.
 */
export type FacadeLockMethod = 'pin' | 'password' | 'pattern' | 'biometric' | null;

export function secretCandidate(method: FacadeLockMethod, text: string): string | null {
  if (method === 'pin') {
    return /^[0-9]{4}$/.test(text) ? text : null;
  }
  if (method === 'password') {
    const t = text.trim();
    return t.length >= 1 && t.length <= 64 && !t.includes('\n') ? t : null;
  }
  return null;
}

/** Notepad: a new note with a non-empty title and an EMPTY body is the
 *  unlock shape; a note with any body text is just a note. */
export function noteSecretCandidate(
  method: FacadeLockMethod,
  title: string,
  body: string,
): string | null {
  return body.trim() === '' ? secretCandidate(method, title) : null;
}

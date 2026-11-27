/**
 * The facade entry key: what must be entered first in a disguised screen
 * before the real secret (or the hidden long press) is accepted. Default 123.
 * Pure rules, no I/O.
 */
export const DEFAULT_FACADE_KEY = '123';
export const FACADE_KEY_MIN = 3;
export const FACADE_KEY_MAX = 8;
/** A key of exactly this length would look like a PIN attempt in the
 *  calculator (4 digits then =), so it is never allowed. */
export const PIN_LENGTH = 4;

export type FacadeKeyShape = 'ok' | 'format' | 'length' | 'pin-length';

/** Shape check for a NEW key (trimmed, digits only, 3 to 8, not 4). */
export function facadeKeyShape(text: string): FacadeKeyShape {
  const t = text.trim();
  if (!/^[0-9]+$/.test(t)) {
    return 'format';
  }
  if (t.length < FACADE_KEY_MIN || t.length > FACADE_KEY_MAX) {
    return 'length';
  }
  if (t.length === PIN_LENGTH) {
    return 'pin-length';
  }
  return 'ok';
}

/** The Lock and Privacy tab opens only after a fresh fingerprint. A pass
 *  stays valid for this long while the user moves around settings. */
export const PRIVACY_UNLOCK_WINDOW_MS = 2 * 60 * 1000;

let unlockedAt = 0;

export function privacyUnlocked(now: number): boolean {
  return unlockedAt > 0 && now - unlockedAt >= 0 && now - unlockedAt < PRIVACY_UNLOCK_WINDOW_MS;
}
export function markPrivacyUnlocked(now: number): void {
  unlockedAt = now;
}
export function clearPrivacyUnlock(): void {
  unlockedAt = 0;
}

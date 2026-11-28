/**
 * 8.0.1 — instant mute toggle. The next value is read from the store NOW (not
 * from a render closure, which is one render behind on a fast second tap), the
 * active player is flipped first so the sound changes in the same tick, and the
 * store (icon, other items) follows. The effect in VideoItem that re-asserts
 * `player.muted` later just writes the same value.
 */
export function toggleMute(
  player: { muted: boolean } | null | undefined,
  isActive: boolean,
  getMuted: () => boolean,
  setMuted: (muted: boolean) => void,
): boolean {
  const next = !getMuted();
  if (isActive && player) {
    try {
      player.muted = next;
    } catch (e) {
      console.warn('mute toggle failed on the player', e);
    }
  }
  setMuted(next);
  return next;
}

/**
 * v6.10.x (تقرير المرحلة 4، V-08) — player-registry bookkeeping — PURE logic.
 *
 * FlatList recycles cells: when the item at `index` re-renders with a NEW
 * video (or the queue shifts under a delete), the incoming cell can register
 * its player BEFORE the outgoing cell's cleanup runs. An unconditional
 * `delete(index)` then removed the NEW player — the active player reference
 * was lost (sheet pause/resume, background pause and the seek/boost
 * gestures all went dead) until something re-registered the slot.
 *
 * Identity-guarded removal: only delete when the slot still holds the
 * departing instance.
 */

/**
 * Removes `index` from the registry. With `expected` set (the player that
 * is unregistering itself), the slot is only cleared when it still holds
 * THAT instance — a recycled cell's newer registration wins.
 *
 * @returns true when the slot was actually removed.
 */
export function removePlayerIfCurrent<T>(
  registry: Map<number, T>,
  index: number,
  expected: T | null | undefined,
): boolean {
  if (!expected) {
    registry.delete(index);
    return true;
  }
  if (registry.get(index) === expected) {
    registry.delete(index);
    return true;
  }
  return false;
}

/**
 * Normalizes anything thrown (or rejected with) into a real Error.
 *
 * Cleanup finding (DRY): this exact ternary was duplicated inline in 14
 * files (16 sites) — every catch block that logs via appendErrorLog or
 * rethrows a normalized error re-implemented it, and services/mediaSync
 * already carried a private copy. One pure, dependency-free helper now
 * serves all of them.
 *
 * - An actual Error instance is returned AS-IS (same reference) so stacks
 *   and subclass checks survive.
 * - Anything else (string, plain object, null…) is wrapped: String(value)
 *   becomes the message, exactly like the previous inline copies.
 */
export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

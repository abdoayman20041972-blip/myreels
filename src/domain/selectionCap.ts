/**
 * 8.2.0 — the multi-select batch cap («الحد الأقصى … فيديو في المرة»).
 *
 * It used to be the constant MAX_SELECTION = 20 with no way to change it. The
 * number is now the user's (Settings > المكتبة), bounded by what a batch can
 * honestly do: every selected gallery video is COPIED into the app sandbox
 * before its original is deleted, so the cap is a real disk and time cost, not
 * a UI preference. 50 is the ceiling for that reason.
 *
 * PURE — no React/Expo imports.
 */

export const SELECTION_CAP_CHOICES = [5, 10, 20, 40, 50] as const;

export type SelectionCap = (typeof SELECTION_CAP_CHOICES)[number];

export const DEFAULT_SELECTION_CAP: SelectionCap = 20;

/** The hard ceiling, also what the copy/delete engine is sized for. */
export const MAX_SELECTION_CAP: SelectionCap = 50;

/** Stored value -> a valid cap. Anything unknown or out of range = the default. */
export function parseSelectionCap(raw: string | null | undefined): SelectionCap {
  if (raw == null || raw === '') {
    return DEFAULT_SELECTION_CAP;
  }
  const n = Number(raw);
  return (SELECTION_CAP_CHOICES as readonly number[]).includes(n)
    ? (n as SelectionCap)
    : DEFAULT_SELECTION_CAP;
}

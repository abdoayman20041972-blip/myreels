/** Prompt 4 — helpers for notes tied to a moment in the video. */

/** 14_000 -> "0:14", 75_000 -> "1:15", 3_725_000 -> "1:02:05". */
export function formatNoteTime(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  }
  return `${m}:${ss}`;
}

/** The position (ms) to store for a new note from a player's currentTime
 *  (seconds); null when it is not a usable number. */
export function notePositionFromSeconds(seconds: number | null | undefined): number | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  return Math.round(seconds * 1000);
}

/**
 * v6.5.2 — epoch-timestamp hygiene.
 *
 * The Video Info sheet showed a corrupted date (a year like ٤٩۳۹۳) because
 * `MediaLibrary.Asset.creationTime` is DOCUMENTED in seconds and every write
 * path multiplied it by 1000 — but on some Android providers the value
 * already arrives in milliseconds, so the ×1000 produced a giant number
 * that `new Date()` rendered as a far-future year. Rows written that way
 * live in the DB forever, so the fix has two halves:
 *
 *  1. WRITE paths normalize BEFORE storing (seconds → ms, ms kept as-is),
 *  2. READ paths (the formatters here) normalize again, which also repairs
 *     already-corrupted rows by undoing the extra ×1000.
 */

/** ms epoch for year ~5138 — anything at/above this was multiplied too far. */
const MS_CEILING = 1e14;
/** Real second-epochs are ~1.7e9; real ms-epochs are ~1.7e12 and up. */
const SECONDS_CEILING = 1e11;

/**
 * Coerce any epoch-ish number (seconds, milliseconds, or a corrupted
 * seconds×1000-of-milliseconds) into a sane millisecond epoch.
 * Zero/negative/NaN/Infinity → 0 (callers render a dash).
 */
export function normalizeEpochMs(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  let t = value;
  // Corrupted rows (ms already ×1000): undo each extra multiplication.
  while (t >= MS_CEILING) {
    t = Math.round(t / 1000);
  }
  // Plain seconds: lift to milliseconds.
  if (t < SECONDS_CEILING) {
    t = Math.round(t * 1000);
  }
  return t;
}

/** "2026/11/17" — Western digits, the format the user asked for. */
export function formatDateArabic(value: number): string {
  const t = normalizeEpochMs(value);
  if (t === 0) {
    return '-';
  }
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) {
    return '-';
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/**
 * v6.10.x (تقرير المرحلة 4، V-02) — the date a video row can actually SHOW.
 *
 * Many providers (and every private/imported row without a probed
 * DATE_TAKEN) store `file_created_at = 0`, while the row still carries a
 * sane `file_modified_at` and always an `added_to_library_at`. Rendering
 * the bare `file_created_at` then produced a lone "-" in the Info sheet.
 * The fallback chain keeps the first field that actually holds a value.
 */
export function videoDisplayDate(video: {
  file_created_at: number;
  file_modified_at: number | null;
  added_to_library_at: number;
}): string {
  const value = video.file_created_at || video.file_modified_at || video.added_to_library_at;
  return formatDateArabic(value ?? 0);
}

/**
 * "2026/11/17 — 1:51 م" — date, an em-dash separator, then 12-hour time
 * with ص/م. Replaces `toLocaleString('ar')`, whose output glues the time
 * straight onto the date with no separator.
 */
export function formatDateTimeArabic(value: number): string {
  const t = normalizeEpochMs(value);
  if (t === 0) {
    return '-';
  }
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) {
    return '-';
  }
  const date = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  const meridiem = d.getHours() < 12 ? 'ص' : 'م';
  let hours = d.getHours() % 12;
  if (hours === 0) {
    hours = 12;
  }
  const time = `${hours}:${String(d.getMinutes()).padStart(2, '0')} ${meridiem}`;
  return `${date} — ${time}`;
}

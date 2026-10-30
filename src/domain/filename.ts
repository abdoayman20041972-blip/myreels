/**
 * Filename sanitization for file-system writes (Phase 3).
 *
 * MediaStore display names are usually safe, but edge cases exist: names
 * coming through exotic providers or relinked rows can contain path
 * separators, control characters, or be empty — any of which would make
 * `new File(dir, name)` create unintended nested paths or throw.
 *
 * IMPORTANT: display names in the UI are NEVER altered — the raw filename
 * from the database is what the user sees (caption, video info). This runs
 * only at the file-operation boundary (share cache copies).
 */

/** Characters that are unsafe in a single path segment (control, separators,
 * NUL, and the classic reserved set). */
const UNSAFE_CHARS = /[\u0000-\u001f\u007f\\/:%*?"<>|]/g;

/** Max UTF-8 bytes for the base part (before the timestamp prefix + the
 * extension). 120 bytes keeps the worst case (4-byte chars) + prefix (14) +
 * extension (20) safely under the 255-byte filename limit. */
const MAX_BASE_BYTES = 120;

/** Extensions longer than this are treated as part of the base ("my.long.name"
 * keeps its dots; "clip.mp4" splits into base + ".mp4"). */
const MAX_EXT_CHARS = 5;

function utf8ByteLength(s: string): number {
  let n = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
  }
  return n;
}

/** Truncates by code points (never splits a surrogate pair) to a byte budget. */
function truncateToBytes(s: string, maxBytes: number): string {
  let out = '';
  let bytes = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    const w = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes + w > maxBytes) {
      break;
    }
    out += ch;
    bytes += w;
  }
  return out;
}

/**
 * Returns a name that is safe to use as a single file-system segment:
 * no separators, no control chars, no leading dots (hidden files), non-empty,
 * and short enough to survive the 255-byte limit even with a prefix added by
 * the caller. The extension is preserved when recognizable.
 */
export function sanitizeFilename(raw: string, fallback = 'video'): string {
  const name = (raw ?? '')
    .replace(UNSAFE_CHARS, '_')
    .trim()
    .replace(/^\.+/, '');
  if (!name) {
    return fallback;
  }

  const dot = name.lastIndexOf('.');
  let base = name;
  let ext = '';
  if (dot > 0 && name.length - dot - 1 <= MAX_EXT_CHARS) {
    base = name.slice(0, dot);
    ext = name.slice(dot); // includes the dot
  }
  if (!base || utf8ByteLength(base) === 0) {
    base = fallback;
  }
  base = truncateToBytes(base, MAX_BASE_BYTES);
  if (!base) {
    base = fallback;
  }
  return `${base}${ext}`;
}

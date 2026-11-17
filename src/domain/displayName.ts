/**
 * v6.7 — the DISPLAY name for the feed's filename caption.
 *
 * Raw MediaStore names are technical ("video-1793334439676.mp4"): the
 * extension is noise inside a caption that already sits on a video player.
 * This strips ONLY well-known media extensions — a trailing version/date
 * segment like "clip.2026.11.17" or a non-media tail like "my.video" stays
 * intact, so nothing a user actually named gets eaten.
 *
 * Pure display layer: the database row, search matching and file-system
 * operations keep using the RAW filename (see sanitizeFilename for the fs
 * boundary — that one never alters what the user typed either).
 */

/** Lowercase media extensions a gallery/camera video can carry. Anything
 * else after the last dot is treated as part of the name. */
const MEDIA_EXTENSIONS = new Set([
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', '3gp', '3g2', 'mts', 'm2ts',
  'mpg', 'mpeg', 'wmv', 'flv', 'ts', 'hevc',
]);

/** "video-1793334439676.mp4" → "video-1793334439676"; unknown or absent
 *  extensions pass through untouched; empty/null-ish input returns as-is. */
export function displayVideoName(raw: string): string {
  const name = (raw ?? '').trim();
  if (!name) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  // No dot, dot at the start (hidden file), or a trailing dot: nothing to strip.
  if (dot <= 0 || dot === name.length - 1) {
    return name;
  }
  const ext = name.slice(dot + 1).toLowerCase();
  return MEDIA_EXTENSIONS.has(ext) ? name.slice(0, dot) : name;
}

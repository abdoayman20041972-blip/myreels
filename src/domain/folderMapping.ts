/**
 * Album title -> display name mapping (plan 5.3) — PURE logic.
 * Case-insensitive contains-match, first hit wins. Table-driven for easy extension.
 *
 * Note: the single-letter keyword 'x' is matched EXACTLY (not contains) to avoid
 * nonsense matches like "Xbox" or "Max" — logged in DEVIATIONS.md.
 */

type AliasEntry = {
  keywords: readonly string[];
  display: string;
  exactOnly?: boolean;
};

const ALIAS_TABLE: readonly AliasEntry[] = [
  { keywords: ['tiktok'], display: 'TikTok' },
  { keywords: ['whatsapp'], display: 'واتساب' },
  { keywords: ['instagram'], display: 'إنستجرام' },
  { keywords: ['facebook', 'fb'], display: 'فيسبوك' },
  { keywords: ['telegram'], display: 'تليجرام' },
  { keywords: ['youtube', 'snaptube', 'vidmate'], display: 'يوتيوب / تحميلات' },
  { keywords: ['twitter', 'x'], display: 'X', exactOnly: true },
  { keywords: ['snapchat'], display: 'سناب شات' },
  { keywords: ['camera', 'dcim'], display: 'الكاميرا' },
  { keywords: ['download'], display: 'التحميلات' },
  { keywords: ['screenrecord', 'screen record'], display: 'تسجيل الشاشة' },
  { keywords: ['movies'], display: 'أفلام' },
];

/** Returns the display name for an album title, or the title as-is. */
export function mapAlbumTitleToDisplayName(albumTitle: string): string {
  const title = albumTitle.trim().toLowerCase();
  for (const entry of ALIAS_TABLE) {
    for (const keyword of entry.keywords) {
      if (entry.exactOnly) {
        if (title === keyword) {
          return entry.display;
        }
      } else if (title.includes(keyword)) {
        return entry.display;
      }
    }
  }
  return albumTitle.trim();
}

/** Folder used for videos with no usable album. */
export const UNSORTED_FOLDER_ID = 'unsorted';
export const UNSORTED_DISPLAY_NAME = 'غير مصنف';

/** v2.4 — app-private link downloads live here (never in the phone gallery). */
export const DOWNLOADS_FOLDER_ID = 'downloads';
export const DOWNLOADS_DISPLAY_NAME = 'التنزيلات';

/**
 * v2.5→v2.6 — LEGACY identifiers of the removed "الفيديوهات الخاصة" pseudo
 * folder. Kept ONLY because DB migration v5 needs to recognize rows that were
 * moved there by v2.5 (and tests assert them). No new code may route videos
 * into this folder: app-only privacy is the per-video is_private mark now.
 */
export const PRIVATE_FOLDER_ID = 'private';
export const PRIVATE_DISPLAY_NAME = 'الفيديوهات الخاصة';

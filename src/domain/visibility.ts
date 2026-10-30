/**
 * Library visibility rules (v2.1) — PURE logic.
 *
 * A video row carries two independent flags:
 * - is_missing: the file vanished from the gallery (old rule).
 * - is_hidden:  the user moved it to the hidden folder (new rule). The video
 *   stays in its original folder_id; only the presentation changes.
 */

type VisibilityInput = {
  is_missing: 0 | 1;
  is_hidden: 0 | 1;
};

/** Normal library surfaces (feeds, folders, search, counts, badge). */
export const isLibraryVisible = (v: VisibilityInput): boolean =>
  v.is_missing === 0 && v.is_hidden === 0;

/** Only inside the hidden folder. */
export const isInHiddenFolder = (v: VisibilityInput): boolean =>
  v.is_missing === 0 && v.is_hidden === 1;

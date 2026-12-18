/**
 * 8.3.6 — media ids and the shape the newer media-library API needs. PURE.
 *
 * `expo-media-library/next` builds an `Asset` from a full media URI
 * (`content://media/...` on Android, `ph://...` on iOS). The ids this app
 * stores come from the picker and are bare MediaStore ids, so every call to
 * `Asset.delete` was rejected with "All requested items must be referenced by
 * specific ID" and the app fell back to the legacy call every single time.
 * That fallback is the path that actually deletes, so the only thing the
 * rejection produced was a line in the error log.
 */

/** True only for an id that already IS a media URI. */
export function isMediaUri(id: string): boolean {
  return /^(content|ph|assets-library):\/\//i.test(id.trim());
}

/** True when the next media-library API can be handed this whole batch. */
export function canUseNextMediaApi(ids: readonly string[]): boolean {
  return ids.length > 0 && ids.every(isMediaUri);
}

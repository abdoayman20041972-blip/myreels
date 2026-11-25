/**
 * Database row types (plan 4).
 */

export type FolderRow = {
  id: string; // MediaLibrary album id, or 'unsorted'
  album_title: string;
  display_name: string;
  created_at: number;
};

/**
 * v2.4 — where the FILE physically lives.
 * - 'gallery': MediaStore asset (id = MediaLibrary asset id, uri = content://).
 * - 'private': app-internal sandbox (uri = file:// under files/); never visible
 *   to the gallery or any other app. Used by link downloads (files/downloads)
 *   and the hidden vault (files/vault).
 */
type VideoStorage = 'gallery' | 'private';

export type VideoRow = {
  id: string; // MediaLibrary asset id, or a generated id for private rows
  uri: string;
  filename: string;
  folder_id: string;
  storage: VideoStorage;
  duration_ms: number;
  width: number | null;
  height: number | null;
  file_created_at: number;
  file_modified_at: number | null;
  added_to_library_at: number;
  is_missing: 0 | 1;
  /** v2.1: 1 = moved to the hidden folder (presentation only; folder_id
   *  and all state are untouched). DB v3. */
  is_hidden: 0 | 1;
  /** v2.6: 1 = "خاص بالتطبيق" — the user marked this video app-only. The
   *  FILE lives in the app sandbox (invisible to every other app) but the
   *  row KEEPS its original folder_id and stays visible in the reels, in its
   *  folder and in search — the opposite of is_hidden. Only ever 1 together
   *  with storage='private' and is_hidden=0. DB v5. */
  is_private: 0 | 1;
  watched_ms: number;
  is_seen: 0 | 1;
  seen_at: number | null;
  liked: 0 | 1;
  liked_at: number | null;
  playback_rate: number;
  /** 1 = the user picked this video's speed explicitly (follows its own rate,
   *  not the global default speed). Added in DB v2. */
  playback_rate_custom: 0 | 1;
  category: string | null; // reserved for future AI classification
  /** v6.1: the user's in-app display-name override (rename). NULL = show the
   *  file's filename. The file itself is never touched. DB v6. */
  custom_name: string | null;
  /** v8: file size in bytes; null = not measured yet. */
  size_bytes?: number | null;
  /** v11: 1 = the file at `uri` is an encrypted MRLV video (app-only). */
  is_encrypted?: 0 | 1;
};

export type CommentRow = {
  id: number;
  video_id: string;
  body: string;
  created_at: number;
  updated_at: number;
  /** Prompt 4: second of the video the note is tied to (ms); null = general note. */
  position_ms?: number | null;
};

/** v6.5 — a USER-CREATED folder («مجلداتي»): a named, icon-decorated
 * PLAYLIST. Membership rows live in user_folder_items; videos keep their
 * real device folder_id and may belong to any number of user folders. */
export type UserFolderRow = {
  id: string; // 'uf_<timestamp>_<rand>'
  name: string;
  icon: string; // a USER_FOLDER_ICONS id (domain/userFolders)
  created_at: number;
};

/** One membership row (order = add order). */
export type UserFolderItemRow = {
  folder_id: string;
  video_id: string;
  position: number;
  added_at: number;
};

/** Input for inserting/updating videos from a MediaLibrary scan. */
export type VideoScanInput = {
  id: string;
  uri: string;
  filename: string;
  folder_id: string;
  duration_ms: number;
  width: number | null;
  height: number | null;
  file_created_at: number;
  file_modified_at: number | null;
};

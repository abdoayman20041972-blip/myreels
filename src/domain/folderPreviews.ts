import type { VideoRow } from '@/data/types';
import { isLibraryVisible } from '@/domain/visibility';

/** Up to `max` newest visible videos per folder id, for the 3-preview covers. */
export function computeFolderPreviews(
  videos: Iterable<VideoRow>,
  max = 3,
): Record<string, VideoRow[]> {
  const out: Record<string, VideoRow[]> = {};
  for (const v of videos) {
    if (!isLibraryVisible(v)) {
      continue;
    }
    (out[v.folder_id] ??= []).push(v);
  }
  for (const id of Object.keys(out)) {
    out[id] = out[id].sort((a, b) => b.file_created_at - a.file_created_at).slice(0, max);
  }
  return out;
}

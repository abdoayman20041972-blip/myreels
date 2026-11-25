import type { VideoRow } from '../data/types';

export type FolderUsage = { folderId: string; bytes: number; count: number };

export type SpaceUsage = {
  totalBytes: number;
  /** Videos whose size is not measured yet (the bar excludes them). */
  unknownCount: number;
  byFolder: FolderUsage[];
  top: VideoRow[];
};

/** Sum sizes over visible, measured videos; folders and top list sorted desc. */
export function computeSpaceUsage(videos: Iterable<VideoRow>, topN = 10): SpaceUsage {
  const folders = new Map<string, FolderUsage>();
  const measured: VideoRow[] = [];
  let total = 0;
  let unknown = 0;
  for (const v of videos) {
    if (v.is_missing === 1 || v.is_hidden === 1) {
      continue;
    }
    if (v.size_bytes == null) {
      unknown += 1;
      continue;
    }
    total += v.size_bytes;
    measured.push(v);
    const f = folders.get(v.folder_id) ?? { folderId: v.folder_id, bytes: 0, count: 0 };
    f.bytes += v.size_bytes;
    f.count += 1;
    folders.set(v.folder_id, f);
  }
  const byFolder = [...folders.values()].sort((a, b) => b.bytes - a.bytes);
  const top = measured
    .sort((a, b) => (b.size_bytes ?? 0) - (a.size_bytes ?? 0) || (a.id < b.id ? -1 : 1))
    .slice(0, topN);
  return { totalBytes: total, unknownCount: unknown, byFolder, top };
}

/** "1.4 GB" / "230 MB" / "12 KB" (digits stay LTR in the UI). */
export function formatBytes(bytes: number): string {
  if (!(bytes > 0)) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const rounded = value >= 100 || i === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[i]}`;
}

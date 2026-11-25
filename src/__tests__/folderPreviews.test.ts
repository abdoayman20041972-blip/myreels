import { computeFolderPreviews } from '@/domain/folderPreviews';
import type { VideoRow } from '@/data/types';

const v = (id: string, folder: string, t: number, hidden: 0 | 1 = 0) =>
  ({ id, folder_id: folder, file_created_at: t, is_missing: 0, is_hidden: hidden }) as unknown as VideoRow;

describe('computeFolderPreviews', () => {
  it('keeps the 3 newest visible per folder', () => {
    const r = computeFolderPreviews([v('a', 'f', 1), v('b', 'f', 4), v('c', 'f', 3), v('d', 'f', 2), v('h', 'f', 9, 1), v('x', 'g', 1)]);
    expect(r.f.map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(r.g.map((x) => x.id)).toEqual(['x']);
  });
  it('is empty for no videos', () => {
    expect(computeFolderPreviews([])).toEqual({});
  });
});

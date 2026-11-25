import { computeSpaceUsage, formatBytes } from '@/domain/spaceAnalyzer';
import type { VideoRow } from '@/data/types';

const v = (id: string, folder: string, size: number | null, o: Partial<VideoRow> = {}) =>
  ({ id, folder_id: folder, size_bytes: size, is_missing: 0, is_hidden: 0, ...o }) as unknown as VideoRow;

describe('computeSpaceUsage', () => {
  it('sums, groups and ranks', () => {
    const r = computeSpaceUsage([v('a', 'f', 100), v('b', 'f', 300), v('c', 'g', 200), v('d', 'g', null), v('e', 'g', 999, { is_hidden: 1 }), v('x', 'g', 5, { is_missing: 1 })]);
    expect(r.totalBytes).toBe(600);
    expect(r.unknownCount).toBe(1);
    expect(r.byFolder.map((f) => [f.folderId, f.bytes, f.count])).toEqual([['f', 400, 2], ['g', 200, 1]]);
    expect(r.top.map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('caps the top list', () => {
    const many = Array.from({ length: 15 }, (_, i) => v(`v${i}`, 'f', i + 1));
    expect(computeSpaceUsage(many).top.length).toBe(10);
  });
});

describe('formatBytes', () => {
  it('formats units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5 MB');
    expect(formatBytes(1.4 * 1024 ** 3)).toBe('1.4 GB');
  });
});

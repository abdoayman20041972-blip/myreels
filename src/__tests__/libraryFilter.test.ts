import { filterFolderEntries, likedFolderIdsOf } from '@/domain/libraryFilter';

const e = (id: string, variant: string, unseen: number) => ({ id, variant, counts: { total: 5, unseen } });
const list = [e('all', 'all', 2), e('liked', 'liked', 0), e('img', 'images', 0), e('hid', 'hidden', 0), e('a', 'folder', 3), e('b', 'folder', 0)];

describe('libraryFilter', () => {
  it('all keeps everything', () => {
    expect(filterFolderEntries(list, 'all', new Set()).length).toBe(6);
  });
  it('unseen keeps only cards with unseen videos', () => {
    expect(filterFolderEntries(list, 'unseen', new Set()).map((x) => x.id)).toEqual(['all', 'a']);
  });
  it('liked keeps liked card and folders with liked videos', () => {
    expect(filterFolderEntries(list, 'liked', new Set(['b'])).map((x) => x.id)).toEqual(['liked', 'b']);
  });
  it('likedFolderIdsOf ignores hidden/missing', () => {
    const s = likedFolderIdsOf([
      { folder_id: 'a', liked: 1, is_missing: 0, is_hidden: 0 },
      { folder_id: 'b', liked: 1, is_missing: 1, is_hidden: 0 },
      { folder_id: 'c', liked: 1, is_missing: 0, is_hidden: 1 },
    ]);
    expect([...s]).toEqual(['a']);
  });
});

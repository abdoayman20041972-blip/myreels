import {
  FOLDER_NAME_MAX,
  folderDisplayName,
  moveFolderId,
  orderFolders,
  parseFolderNames,
  parseFolderOrder,
  pruneFolderOverrides,
  sanitizeFolderName,
} from '@/domain/folderOverrides';

describe('sanitizeFolderName', () => {
  it('trims, collapses whitespace and caps the length', () => {
    expect(sanitizeFolderName('  إنستجرام  ')).toBe('إنستجرام');
    expect(sanitizeFolderName('a   b\tc')).toBe('a b c');
    expect(sanitizeFolderName('x'.repeat(FOLDER_NAME_MAX + 20))).toHaveLength(FOLDER_NAME_MAX);
    expect(sanitizeFolderName('')).toBe('');
  });
});

describe('parseFolderNames', () => {
  it('keeps valid entries and drops junk without throwing', () => {
    expect(parseFolderNames('{"1":"  الكاميرا ","2":"","3":5}')).toEqual({ '1': 'الكاميرا' });
    expect(parseFolderNames('not json')).toEqual({});
    expect(parseFolderNames('["a"]')).toEqual({});
    expect(parseFolderNames(null)).toEqual({});
  });
});

describe('parseFolderOrder', () => {
  it('keeps a de-duplicated list of non-empty ids', () => {
    expect(parseFolderOrder('["a","b","a",""]')).toEqual(['a', 'b']);
    expect(parseFolderOrder('{"a":1}')).toEqual([]);
    expect(parseFolderOrder(null)).toEqual([]);
  });
});

describe('folderDisplayName', () => {
  it('prefers the user name and falls back to the sync name', () => {
    expect(folderDisplayName('1', 'إنستجرام', { '1': 'ريلز انستا' })).toBe('ريلز انستا');
    expect(folderDisplayName('2', 'إنستجرام', { '1': 'ريلز انستا' })).toBe('إنستجرام');
  });
});

describe('orderFolders', () => {
  const folders = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('puts listed ids first in the saved order, then the rest as given', () => {
    expect(orderFolders(folders, ['c', 'a']).map((f) => f.id)).toEqual(['c', 'a', 'b']);
  });

  it('skips ids that no longer exist and never duplicates', () => {
    expect(orderFolders(folders, ['zzz', 'b', 'b']).map((f) => f.id)).toEqual(['b', 'a', 'c']);
  });

  it('returns the given order untouched when nothing is saved', () => {
    expect(orderFolders(folders, []).map((f) => f.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('pruneFolderOverrides', () => {
  it('drops names and order entries whose folder is gone', () => {
    const out = pruneFolderOverrides({ a: 'A', gone: 'G' }, ['gone', 'a'], new Set(['a']));
    expect(out).toEqual({ names: { a: 'A' }, order: ['a'] });
  });
});

describe('moveFolderId', () => {
  it('moves one step and refuses at the edges', () => {
    expect(moveFolderId(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveFolderId(['a', 'b', 'c'], 'b', 'down')).toEqual(['a', 'c', 'b']);
    expect(moveFolderId(['a', 'b', 'c'], 'a', 'up')).toBeNull();
    expect(moveFolderId(['a', 'b', 'c'], 'c', 'down')).toBeNull();
    expect(moveFolderId(['a', 'b', 'c'], 'zzz', 'up')).toBeNull();
  });
});

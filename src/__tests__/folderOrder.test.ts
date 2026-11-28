import {
  isUserFolderNameTaken,
  moveFolderId,
  orderUserFolders,
  parseUserFolderOrder,
} from '../domain/userFolders';

describe('orderUserFolders (8.0.4, tested by tests)', () => {
  const f = (id: string) => ({ id });
  it('no saved order: the given (newest first) order is kept', () => {
    expect(orderUserFolders([f('c'), f('b'), f('a')], []).map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });
  it('saved order wins; new folders come first; deleted ids are ignored', () => {
    const out = orderUserFolders([f('n'), f('c'), f('b'), f('a')], ['a', 'gone', 'b', 'c']);
    expect(out.map((x) => x.id)).toEqual(['n', 'a', 'b', 'c']);
  });
  it('never drops or duplicates a folder, even with duplicate saved ids', () => {
    const out = orderUserFolders([f('a'), f('b')], ['b', 'b', 'a', 'a']);
    expect(out.map((x) => x.id)).toEqual(['b', 'a']);
  });
});

describe('parseUserFolderOrder', () => {
  it('reads a JSON array of strings', () => {
    expect(parseUserFolderOrder('["a","b","a",""]')).toEqual(['a', 'b']);
  });
  it('bad data gives an empty list', () => {
    for (const raw of [null, '', 'x', '{"a":1}', '123']) {
      expect(parseUserFolderOrder(raw)).toEqual([]);
    }
    expect(parseUserFolderOrder('[1,"a",null]')).toEqual(['a']);
  });
});

describe('moveFolderId', () => {
  it('swaps with the neighbour', () => {
    expect(moveFolderId(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveFolderId(['a', 'b', 'c'], 'b', 'down')).toEqual(['a', 'c', 'b']);
  });
  it('null at the edges and for an unknown id; input untouched', () => {
    const ids = ['a', 'b'];
    expect(moveFolderId(ids, 'a', 'up')).toBeNull();
    expect(moveFolderId(ids, 'b', 'down')).toBeNull();
    expect(moveFolderId(ids, 'z', 'up')).toBeNull();
    expect(ids).toEqual(['a', 'b']);
  });
});

describe('isUserFolderNameTaken', () => {
  const folders = [
    { id: '1', name: 'Gym' },
    { id: '2', name: 'أفلام' },
  ];
  it('compares sanitized and case-insensitive', () => {
    expect(isUserFolderNameTaken('  gym ', folders)).toBe(true);
    expect(isUserFolderNameTaken('أفلام', folders)).toBe(true);
    expect(isUserFolderNameTaken('new', folders)).toBe(false);
  });
  it('the folder itself does not count', () => {
    expect(isUserFolderNameTaken('Gym', folders, '1')).toBe(false);
    expect(isUserFolderNameTaken('Gym', folders, '2')).toBe(true);
  });
});

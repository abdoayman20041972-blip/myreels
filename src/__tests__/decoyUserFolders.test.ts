import { isDecoyFolderId, newUserFolderId, visibleUserFolders } from '../domain/userFolders';

describe('user folders per session', () => {
  const folders = [
    { id: 'uf_a1_0001', name: 'real' },
    { id: 'ufd_b2_0002', name: 'decoy-made' },
  ];

  it('a real session sees only real folders', () => {
    expect(visibleUserFolders(folders, false).map((f) => f.name)).toEqual(['real']);
  });

  it('a decoy session sees none of the real folders, only its own', () => {
    expect(visibleUserFolders(folders, true).map((f) => f.name)).toEqual(['decoy-made']);
    expect(visibleUserFolders([folders[0]], true)).toEqual([]);
  });

  it('ids minted in a decoy session carry the decoy tag', () => {
    expect(isDecoyFolderId(newUserFolderId(true))).toBe(true);
    expect(isDecoyFolderId(newUserFolderId(false))).toBe(false);
    expect(isDecoyFolderId(newUserFolderId())).toBe(false);
  });
});

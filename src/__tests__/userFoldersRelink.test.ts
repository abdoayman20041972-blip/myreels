import { useUserFoldersStore } from '../state/userFoldersStore';

/**
 * G-02 (phase-5 audit) — the memory half of the relink fix. videosRepo now
 * re-points user_folder_items inside the relink transaction, and the store
 * must mirror that swap in-memory or the «مجلداتي» grids keep holding the
 * dead id (usableFolderVideoIds drops it → the video silently vanishes)
 * until the next full store re-hydrate.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

function seededIds(): string[][] {
  return useUserFoldersStore
    .getState()
    .userFolders.map((f) => [...f.videoIds]);
}

describe('useUserFoldersStore.relinkVideoId (G-02 memory sync)', () => {
  beforeEach(() => {
    useUserFoldersStore.setState({
      hydrated: true,
      userFolders: [
        { id: 'f1', name: 'أ', icon: 'heart', createdAt: 1, videoIds: ['a', 'old', 'b'] },
        { id: 'f2', name: 'ب', icon: 'star', createdAt: 2, videoIds: ['x'] },
        { id: 'f3', name: 'ج', icon: 'flame', createdAt: 3, videoIds: ['new', 'old'] },
      ],
    });
  });

  it('swaps the id in place, preserving the folder order', () => {
    useUserFoldersStore.getState().relinkVideoId('old', 'new');
    const ids = seededIds();
    expect(ids[0]).toEqual(['a', 'new', 'b']);
    // Folders that never held the old id stay untouched.
    expect(ids[1]).toEqual(['x']);
  });

  it('keeps ONE entry when the new id is already a member (UPDATE OR IGNORE + DELETE semantics)', () => {
    useUserFoldersStore.getState().relinkVideoId('old', 'new');
    expect(seededIds()[2]).toEqual(['new']);
  });

  it('is a no-op for identical ids and for ids no folder holds', () => {
    useUserFoldersStore.getState().relinkVideoId('same', 'same');
    useUserFoldersStore.getState().relinkVideoId('ghost', 'phantom');
    expect(seededIds()[0]).toEqual(['a', 'old', 'b']);
  });
});

import { useUserFoldersStore } from '../state/userFoldersStore';
import { useDecoyStore } from '../state/decoyStore';

/** 8.0.4: reorder is a settings-key write only; user folders themselves are never rewritten. */
const mockSave = jest.fn(async (_decoy: boolean, _ids: readonly string[]) => {});
const mockLoad = jest.fn(async () => ({ real: [] as string[], decoy: [] as string[] }));
jest.mock('../data/userFolderOrderRepo', () => ({
  saveUserFolderOrder: (d: boolean, ids: readonly string[]) => mockSave(d, ids),
  loadUserFolderOrders: () => mockLoad(),
}));
const mockFolders = jest.fn();
jest.mock('../data/userFoldersRepo', () => ({
  getAllUserFolders: () => mockFolders(),
  getAllUserFolderItems: async () => [{ folder_id: 'uf_a', video_id: 'v1', position: 1, added_at: 1 }],
}));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));

const mk = (id: string, name: string) => ({ id, name, icon: 'folder' as const, createdAt: 1, videoIds: [] as string[] });

beforeEach(() => {
  mockSave.mockClear();
  mockLoad.mockReset();
  mockLoad.mockResolvedValue({ real: [], decoy: [] });
  useDecoyStore.setState({ active: false } as never);
  useUserFoldersStore.setState({
    hydrated: true,
    userFolders: [mk('uf_a', 'A'), mk('uf_b', 'B'), mk('uf_c', 'C'), mk('ufd_x', 'X'), mk('ufd_y', 'Y')],
  });
});

const names = () => useUserFoldersStore.getState().userFolders.map((f) => f.id);

describe('moveUserFolder', () => {
  it('moves one step, saves only this session ids, keeps decoy folders out of the real key', async () => {
    const ok = await useUserFoldersStore.getState().moveUserFolder('uf_c', 'up');
    expect(ok).toBe(true);
    expect(mockSave).toHaveBeenCalledWith(false, ['uf_a', 'uf_c', 'uf_b']);
    const real = names().filter((id) => id.startsWith('uf_') && !id.startsWith('ufd_'));
    expect(real).toEqual(['uf_a', 'uf_c', 'uf_b']);
    expect(names()).toHaveLength(5);
  });

  it('decoy session writes the decoy key and never the real list', async () => {
    useDecoyStore.setState({ active: true } as never);
    expect(await useUserFoldersStore.getState().moveUserFolder('ufd_y', 'up')).toBe(true);
    expect(mockSave).toHaveBeenCalledWith(true, ['ufd_y', 'ufd_x']);
    expect(names().filter((id) => id.startsWith('uf_') && !id.startsWith('ufd_'))).toEqual(['uf_a', 'uf_b', 'uf_c']);
  });

  it('edge move and unknown id do nothing and write nothing', async () => {
    expect(await useUserFoldersStore.getState().moveUserFolder('uf_a', 'up')).toBe(false);
    expect(await useUserFoldersStore.getState().moveUserFolder('uf_c', 'down')).toBe(false);
    expect(await useUserFoldersStore.getState().moveUserFolder('nope', 'up')).toBe(false);
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('a failed save leaves the list unchanged', async () => {
    mockSave.mockRejectedValueOnce(new Error('disk'));
    const before = names();
    expect(await useUserFoldersStore.getState().moveUserFolder('uf_c', 'up')).toBe(false);
    expect(names()).toEqual(before);
  });

  it('a second tap while a save is in flight is ignored', async () => {
    let release: () => void = () => {};
    mockSave.mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));
    const first = useUserFoldersStore.getState().moveUserFolder('uf_c', 'up');
    const second = await useUserFoldersStore.getState().moveUserFolder('uf_b', 'up');
    expect(second).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(mockSave).toHaveBeenCalledTimes(1);
  });
});

describe('hydrate applies the saved order', () => {
  it('saved ids first-in-order, new folders on top; a failed order read keeps the default', async () => {
    const row = (id: string) => ({ id, name: id, icon: 'folder', created_at: 1 });
    mockFolders.mockResolvedValue([row('uf_new'), row('uf_a'), row('uf_b')]);
    mockLoad.mockResolvedValue({ real: ['uf_b', 'uf_a'], decoy: [] });
    await useUserFoldersStore.getState().hydrate();
    expect(names()).toEqual(['uf_new', 'uf_b', 'uf_a']);
    mockLoad.mockRejectedValue(new Error('x'));
    await useUserFoldersStore.getState().hydrate();
    expect(names()).toEqual(['uf_new', 'uf_a', 'uf_b']);
  });
});

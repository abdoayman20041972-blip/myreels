import { useFolderOverridesStore } from '@/state/folderOverridesStore';
import * as repo from '@/data/folderOverrideRepo';

jest.mock('@/data/folderOverrideRepo', () => ({
  loadFolderNames: jest.fn(),
  loadFolderOrder: jest.fn(),
  saveFolderName: jest.fn(),
  saveFolderOrder: jest.fn(),
}));

jest.mock('@/ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
}));

const mocked = repo as jest.Mocked<typeof repo>;

beforeEach(() => {
  jest.clearAllMocks();
  useFolderOverridesStore.setState({ hydrated: false, names: {}, order: [] });
  mocked.loadFolderNames.mockResolvedValue({});
  mocked.loadFolderOrder.mockResolvedValue([]);
  mocked.saveFolderName.mockResolvedValue(undefined);
  mocked.saveFolderOrder.mockResolvedValue(undefined);
});

describe('folderOverridesStore', () => {
  it('hydrates the stored names and order', async () => {
    mocked.loadFolderNames.mockResolvedValue({ instagram: 'ريلز انستا' });
    mocked.loadFolderOrder.mockResolvedValue(['tiktok', 'instagram']);
    await useFolderOverridesStore.getState().hydrate();
    const s = useFolderOverridesStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.names).toEqual({ instagram: 'ريلز انستا' });
    expect(s.order).toEqual(['tiktok', 'instagram']);
  });

  it('keeps working defaults when the stored JSON cannot be read', async () => {
    mocked.loadFolderNames.mockRejectedValue(new Error('db down'));
    await useFolderOverridesStore.getState().hydrate();
    const s = useFolderOverridesStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.names).toEqual({});
    expect(s.order).toEqual([]);
  });

  it('renames a device folder and writes it through', async () => {
    const ok = await useFolderOverridesStore.getState().renameFolder('instagram', '  ريلز انستا  ');
    expect(ok).toBe(true);
    expect(mocked.saveFolderName).toHaveBeenCalledWith('instagram', 'ريلز انستا');
    expect(useFolderOverridesStore.getState().names).toEqual({ instagram: 'ريلز انستا' });
  });

  it('refuses an empty name and touches nothing', async () => {
    const ok = await useFolderOverridesStore.getState().renameFolder('instagram', '   ');
    expect(ok).toBe(false);
    expect(mocked.saveFolderName).not.toHaveBeenCalled();
    expect(useFolderOverridesStore.getState().names).toEqual({});
  });

  it('leaves the state alone when the rename write fails', async () => {
    mocked.saveFolderName.mockRejectedValue(new Error('disk'));
    const ok = await useFolderOverridesStore.getState().renameFolder('instagram', 'اسم');
    expect(ok).toBe(false);
    expect(useFolderOverridesStore.getState().names).toEqual({});
  });

  it('moves a folder inside the list the screen shows and saves that whole order', async () => {
    const ok = await useFolderOverridesStore
      .getState()
      .moveFolder('b', 'up', ['a', 'b', 'c']);
    expect(ok).toBe(true);
    expect(mocked.saveFolderOrder).toHaveBeenCalledWith(['b', 'a', 'c']);
    expect(useFolderOverridesStore.getState().order).toEqual(['b', 'a', 'c']);
  });

  it('honours an existing saved order when moving', async () => {
    useFolderOverridesStore.setState({ order: ['c', 'b', 'a'] });
    const ok = await useFolderOverridesStore.getState().moveFolder('a', 'up', ['a', 'b', 'c']);
    expect(ok).toBe(true);
    expect(mocked.saveFolderOrder).toHaveBeenCalledWith(['c', 'a', 'b']);
  });

  it('refuses a move at the edge', async () => {
    const ok = await useFolderOverridesStore.getState().moveFolder('a', 'up', ['a', 'b']);
    expect(ok).toBe(false);
    expect(mocked.saveFolderOrder).not.toHaveBeenCalled();
  });

  it('leaves the order alone when the move write fails', async () => {
    mocked.saveFolderOrder.mockRejectedValue(new Error('disk'));
    const ok = await useFolderOverridesStore.getState().moveFolder('b', 'up', ['a', 'b']);
    expect(ok).toBe(false);
    expect(useFolderOverridesStore.getState().order).toEqual([]);
  });
});

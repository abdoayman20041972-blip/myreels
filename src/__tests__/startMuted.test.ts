let mockStored: Record<string, string | null> = {};
const mockSet = jest.fn(async (..._a: unknown[]) => {});
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/settingsRepo', () => ({
  ...jest.requireActual('../data/settingsRepo'),
  getSetting: jest.fn(async (_db: unknown, key: string) => mockStored[key] ?? null),
  setSetting: (...a: unknown[]) => mockSet(...a),
  deleteSetting: jest.fn(async () => {}),
}));

function fresh(): typeof import('../state/settingsStore') {
  let mod!: typeof import('../state/settingsStore');
  jest.isolateModules(() => {
    mod = require('../state/settingsStore');
  });
  return mod;
}

describe('start muted setting', () => {
  beforeEach(() => {
    mockStored = {};
    mockSet.mockClear();
  });

  it('default: the app starts muted', async () => {
    const { useSettingsStore } = fresh();
    expect(useSettingsStore.getState().muted).toBe(true);
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().startMuted).toBe(true);
    expect(useSettingsStore.getState().muted).toBe(true);
  });

  it('off: the app starts with sound', async () => {
    mockStored = { start_muted: '0' };
    const { useSettingsStore } = fresh();
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().startMuted).toBe(false);
    expect(useSettingsStore.getState().muted).toBe(false);
  });

  it('the session mute survives a re-hydrate (never re-seeded mid-session)', async () => {
    const { useSettingsStore } = fresh();
    await useSettingsStore.getState().hydrate();
    useSettingsStore.getState().setMuted(false); // user unmuted
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().muted).toBe(false);
  });

  it('the toggle persists and does not change the current session', async () => {
    const { useSettingsStore } = fresh();
    await useSettingsStore.getState().hydrate();
    await useSettingsStore.getState().setStartMuted(false);
    expect(mockSet).toHaveBeenCalledWith(expect.anything(), 'start_muted', '0');
    expect(useSettingsStore.getState().muted).toBe(true);
  });
});

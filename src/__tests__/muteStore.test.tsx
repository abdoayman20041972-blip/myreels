import { toggleMute } from '../features/feed/toggleMute';
import { useSettingsStore } from '../state/settingsStore';

jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({ __fake: true })) }));

/** 8.0.1 review M3: the REAL settings store, a rapid double toggle. */
describe('mute toggle on the real settings store (tested by tests)', () => {
  it('setMuted is synchronous (no await before the set) and returns nothing to reject', () => {
    useSettingsStore.setState({ muted: false });
    const ret = useSettingsStore.getState().setMuted(true) as unknown;
    expect(ret).toBeUndefined();
    expect(useSettingsStore.getState().muted).toBe(true);
  });

  it('a rapid double toggle ends where it started, player first each time, no unhandled rejection', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    useSettingsStore.setState({ muted: false });
    const writes: boolean[] = [];
    const player = {
      get muted() {
        return writes[writes.length - 1] ?? false;
      },
      set muted(v: boolean) {
        writes.push(v);
      },
    };
    const get = () => useSettingsStore.getState().muted;
    const set = useSettingsStore.getState().setMuted;
    toggleMute(player, true, get, set);
    toggleMute(player, true, get, set); // same tick, no render in between
    expect(writes).toEqual([true, false]);
    expect(useSettingsStore.getState().muted).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(unhandled).not.toHaveBeenCalled();
    process.off('unhandledRejection', unhandled);
  });

  it('works with an async setter too: the store flips before any await resolves', async () => {
    let muted = false;
    const order: string[] = [];
    const asyncSet = (m: boolean): void => {
      muted = m; // synchronous part first
      order.push(`set:${m}`);
      void Promise.resolve().then(() => order.push('async-done'));
    };
    toggleMute({ muted: false }, true, () => muted, asyncSet);
    toggleMute({ muted: false }, true, () => muted, asyncSet);
    expect(muted).toBe(false);
    expect(order.slice(0, 2)).toEqual(['set:true', 'set:false']);
    await Promise.resolve();
  });
});

/**
 * v3.1 — the volume-key unmute service.
 *
 * Policy: the app starts every process muted; ANY genuine hardware volume
 * change (up or down) while the session is muted releases the sound, and
 * nothing re-mutes it until the app is killed completely. These tests pin
 * that behavior with a mocked react-native-volume-manager.
 */

import { startVolumeUnmuteListener } from '../services/volumeUnmute';
import { useSettingsStore } from '../state/settingsStore';

type VolumeListener = (r: { volume: number }) => void;

const listeners: VolumeListener[] = [];

jest.mock('react-native-volume-manager', () => ({
  VolumeManager: {
    getVolume: jest.fn(async () => 0.5),
    addVolumeListener: jest.fn((cb: VolumeListener) => {
      listeners.push(cb);
      return {
        remove: () => {
          const i = listeners.indexOf(cb);
          if (i >= 0) {
            listeners.splice(i, 1);
          }
        },
      };
    }),
  },
}));

// settingsStore pulls the DB module at import time; keep it inert in Jest.
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
  getDb: jest.fn(async () => ({ __fake: true })),
  resetDatabaseSingleton: jest.fn(),
}));

function pressVolumeTo(value: number): void {
  for (const cb of [...listeners]) {
    cb({ volume: value });
  }
}

/** Lets the service's async bootstrap (getVolume -> subscribe) settle. */
async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('startVolumeUnmuteListener (v3.1 — volume keys release the mute)', () => {
  let stop: (() => void) | null = null;

  beforeEach(() => {
    listeners.length = 0;
    useSettingsStore.setState({ muted: true });
    stop = null;
  });

  afterEach(() => {
    stop?.();
    stop = null;
  });

  it('a genuine volume change unmutes the session', async () => {
    stop = startVolumeUnmuteListener();
    await settle();

    pressVolumeTo(0.6); // volume UP
    expect(useSettingsStore.getState().muted).toBe(false);
  });

  it('a volume DOWN press also unmutes (either direction releases the sound)', async () => {
    stop = startVolumeUnmuteListener();
    await settle();

    pressVolumeTo(0.2); // volume DOWN
    expect(useSettingsStore.getState().muted).toBe(false);
  });

  it('does nothing when the session is already unmuted', async () => {
    useSettingsStore.setState({ muted: false });
    stop = startVolumeUnmuteListener();
    await settle();

    pressVolumeTo(0.9);
    expect(useSettingsStore.getState().muted).toBe(false);
  });

  it('an echo of the initial volume read is NOT a key press (stays muted)', async () => {
    stop = startVolumeUnmuteListener();
    await settle();

    pressVolumeTo(0.5); // same as the initial getVolume() -> echo
    expect(useSettingsStore.getState().muted).toBe(true);
  });

  it('after the listener stops, volume presses no longer touch the state', async () => {
    stop = startVolumeUnmuteListener();
    await settle();
    stop();
    stop = null;

    pressVolumeTo(1);
    expect(useSettingsStore.getState().muted).toBe(true);
  });
});

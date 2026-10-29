import { create } from 'zustand';
import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';

/**
 * Global settings: mute persisted in DB, permission snapshot in memory.
 */
export type PermissionSnapshot = {
  granted: boolean;
  limited: boolean;
  canAskAgain: boolean;
  checkedAt: number;
};

type SettingsState = {
  hydrated: boolean;
  muted: boolean;
  permission: PermissionSnapshot | null;
  hydrate: () => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  setPermission: (p: Omit<PermissionSnapshot, 'checkedAt'> | null) => void;
};

export const useSettingsStore = create<SettingsState>()((set) => ({
  hydrated: false,
  muted: false, // default: sound ON
  permission: null,

  hydrate: async () => {
    const db = await openDatabase();
    const mutedRaw = await getSetting(db, SETTINGS_KEYS.muted);
    set({ hydrated: true, muted: mutedRaw === '1' });
  },

  setMuted: async (muted) => {
    set({ muted });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.muted, muted ? '1' : '0');
  },

  setPermission: (p) => {
    if (!p) {
      set({ permission: null });
      return;
    }
    set({ permission: { ...p, checkedAt: Date.now() } });
  },
}));

export const settingsStore = {
  getState: useSettingsStore.getState,
  setState: useSettingsStore.setState,
};

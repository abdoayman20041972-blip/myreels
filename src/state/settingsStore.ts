import { create } from 'zustand';
import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import {
  DEFAULT_SPEED_OPTIONS,
  isDefaultSpeedOption,
  type DefaultSpeed,
} from '../domain/playbackRate';

/**
 * Global settings (Phase 2): mute, haptics, default speed and hide-watched are
 * persisted in the DB; the permission snapshot is memory-only.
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
  /** Haptic feedback on like/share/sheet picks (Phase 2). */
  hapticsEnabled: boolean;
  /** Global default playback speed; videos without an explicit per-video
   *  choice (playback_rate_custom = 0) play at this rate. */
  defaultSpeed: DefaultSpeed;
  /** General feed shows only unseen videos (Phase 2). */
  hideWatched: boolean;
  permission: PermissionSnapshot | null;
  hydrate: () => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  setHapticsEnabled: (enabled: boolean) => Promise<void>;
  setDefaultSpeed: (rate: DefaultSpeed) => Promise<void>;
  setHideWatched: (hide: boolean) => Promise<void>;
  setPermission: (p: Omit<PermissionSnapshot, 'checkedAt'> | null) => void;
};

/** Parses a stored speed; falls back to 1x unless it is a selectable value. */
function parseSpeed(raw: string | null): DefaultSpeed {
  const parsed = Number(raw);
  return raw != null && isDefaultSpeedOption(parsed) ? parsed : 1;
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  hydrated: false,
  muted: false, // default: sound ON
  hapticsEnabled: true, // default: haptics ON
  defaultSpeed: 1,
  hideWatched: false,
  permission: null,

  hydrate: async () => {
    const db = await openDatabase();
    // Deterministic order (muted, haptics, speed, hideWatched) — tests rely on it.
    const [mutedRaw, hapticsRaw, speedRaw, hideRaw] = await Promise.all([
      getSetting(db, SETTINGS_KEYS.muted),
      getSetting(db, SETTINGS_KEYS.hapticsEnabled),
      getSetting(db, SETTINGS_KEYS.defaultSpeed),
      getSetting(db, SETTINGS_KEYS.hideWatched),
    ]);
    set({
      hydrated: true,
      muted: mutedRaw === '1',
      hapticsEnabled: hapticsRaw !== '0',
      defaultSpeed: parseSpeed(speedRaw),
      hideWatched: hideRaw === '1',
    });
  },

  setMuted: async (muted) => {
    set({ muted });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.muted, muted ? '1' : '0');
  },

  setHapticsEnabled: async (enabled) => {
    set({ hapticsEnabled: enabled });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.hapticsEnabled, enabled ? '1' : '0');
  },

  setDefaultSpeed: async (rate) => {
    if (!isDefaultSpeedOption(rate)) {
      return;
    }
    set({ defaultSpeed: rate });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.defaultSpeed, String(rate));
  },

  setHideWatched: async (hide) => {
    set({ hideWatched: hide });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.hideWatched, hide ? '1' : '0');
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

export { DEFAULT_SPEED_OPTIONS };

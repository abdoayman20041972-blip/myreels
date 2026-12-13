import { create } from 'zustand';
import { toError } from '../domain/toError';
import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import {
  DEFAULT_SELECTION_CAP,
  parseSelectionCap,
  type SelectionCap,
} from '../domain/selectionCap';
import { appendErrorLog } from '../ui/errorLog';

/**
 * 8.2.0 — the user's multi-select batch size (Settings > المكتبة).
 *
 * A tiny store of its own instead of a settingsStore field: the value is read
 * by ONE hook (useVideoSelection) and written from ONE screen, and keeping it
 * separate means the big settings hydrate and its destructuring lists are not
 * touched at all. Persisted in the settings table like every other preference.
 */

type SelectionCapState = {
  hydrated: boolean;
  cap: SelectionCap;
  hydrate: () => Promise<void>;
  setCap: (cap: SelectionCap) => Promise<void>;
};

export const useSelectionCapStore = create<SelectionCapState>()((set) => ({
  hydrated: false,
  cap: DEFAULT_SELECTION_CAP,

  hydrate: async () => {
    try {
      const db = await openDatabase();
      set({ hydrated: true, cap: parseSelectionCap(await getSetting(db, SETTINGS_KEYS.selectionCap)) });
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[selectionCap] hydrate: ${err.message}`,
        stack: err.stack,
        at: Date.now(),
      });
      set({ hydrated: true, cap: DEFAULT_SELECTION_CAP });
    }
  },

  setCap: async (cap) => {
    // Optimistic: the setting is a UI bound, and a failed write only means the
    // old number comes back on the next launch.
    set({ cap });
    try {
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.selectionCap, String(cap));
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[selectionCap] save: ${err.message}`,
        at: Date.now(),
      });
    }
  },
}));

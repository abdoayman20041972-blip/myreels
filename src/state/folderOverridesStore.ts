import { create } from 'zustand';
import { toError } from '../domain/toError';
import {
  loadFolderNames,
  loadFolderOrder,
  saveFolderName,
  saveFolderOrder,
} from '../data/folderOverrideRepo';
import {
  moveFolderId,
  orderFolders,
  sanitizeFolderName,
} from '../domain/folderOverrides';
import { appendErrorLog } from '../ui/errorLog';

/**
 * 8.2.0 — the user's names and order for the DEVICE folders («مجلدات الجهاز»:
 * the gallery albums the sync builds). Kept separate from libraryStore on
 * purpose: the library store mirrors the device scan and is replaced wholesale
 * on every sync, while these are pure app data that must survive every rescan.
 *
 * Both are display-only (see domain/folderOverrides): a folder's identity is
 * its album id, so nothing here can move a video between folders.
 */

type FolderOverridesState = {
  hydrated: boolean;
  /** folderId -> the user's name (absent = the sync's display_name). */
  names: Record<string, string>;
  /** Saved display order (empty = the screens' own default sort). */
  order: string[];

  hydrate: () => Promise<void>;
  /** true = saved; false = empty name or the write failed (nothing changed). */
  renameFolder: (folderId: string, name: string) => Promise<boolean>;
  /**
   * Moves a folder one step in the list the caller is SHOWING and saves that
   * whole list as the explicit order. false = edge, missing id or a failed
   * save (the stored order is unchanged then).
   */
  moveFolder: (
    folderId: string,
    direction: 'up' | 'down',
    visibleIds: readonly string[],
  ) => Promise<boolean>;
  /**
   * 8.2.0 — saves a WHOLE order (the drag-and-drop drop on the folders grid).
   * false = the write failed and the stored order is unchanged.
   */
  saveOrder: (ids: readonly string[]) => Promise<boolean>;
};

function logFolderOverrideFailure(where: string, error: unknown): void {
  const err = toError(error);
  appendErrorLog({
    message: `[folderOverrides] ${where}: ${err.message}`,
    stack: err.stack,
    at: Date.now(),
  });
}

export const useFolderOverridesStore = create<FolderOverridesState>()((set, get) => ({
  hydrated: false,
  names: {},
  order: [],

  hydrate: async () => {
    try {
      const [names, order] = await Promise.all([loadFolderNames(), loadFolderOrder()]);
      set({ hydrated: true, names, order });
    } catch (error) {
      // A failed read keeps the defaults: the sync's names and the screens'
      // own sort. Never blocks the folders tab.
      logFolderOverrideFailure('hydrate', error);
      set({ hydrated: true, names: {}, order: [] });
    }
  },

  renameFolder: async (folderId, name) => {
    const clean = sanitizeFolderName(name);
    if (!clean) {
      return false;
    }
    try {
      await saveFolderName(folderId, clean);
    } catch (error) {
      logFolderOverrideFailure(`rename (${folderId})`, error);
      return false;
    }
    set({ names: { ...get().names, [folderId]: clean } });
    return true;
  },

  saveOrder: async (ids) => {
    const clean = ids.filter((id, index) => id !== '' && ids.indexOf(id) === index);
    try {
      await saveFolderOrder(clean);
    } catch (error) {
      logFolderOverrideFailure('save order', error);
      return false;
    }
    set({ order: clean });
    return true;
  },

  moveFolder: async (folderId, direction, visibleIds) => {
    // The saved order wins over the caller's list; folders the order does not
    // mention keep the caller's order behind it — the same rule the screens
    // render with, so "up" always means "up in what he is looking at".
    const current = orderFolders(
      visibleIds.map((id) => ({ id })),
      get().order,
    ).map((entry) => entry.id);
    const next = moveFolderId(current, folderId, direction);
    if (!next) {
      return false;
    }
    try {
      await saveFolderOrder(next);
    } catch (error) {
      logFolderOverrideFailure(`move (${folderId})`, error);
      return false;
    }
    set({ order: next });
    return true;
  },
}));

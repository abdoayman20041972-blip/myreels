import { useMemo } from 'react';
import { create } from 'zustand';
import { toError } from '../domain/toError';
import { openDatabase } from '../data/db';
import * as userFoldersRepo from '../data/userFoldersRepo';
import { loadUserFolderOrders, saveUserFolderOrder } from '../data/userFolderOrderRepo';
import type { UserFolderRow } from '../data/types';
import {
  DEFAULT_USER_FOLDER_ICON,
  moveFolderId,
  newUserFolderId,
  orderUserFolders,
  parseUserFolderIcon,
  sanitizeUserFolderName,
  visibleUserFolders,
  type UserFolderIcon,
} from '../domain/userFolders';
import { appendErrorLog } from '../ui/errorLog';
import { isDecoySession, useDecoyStore } from './decoyStore';

/**
 * v6.5 — USER-CREATED FOLDERS store («مجلداتي»).
 *
 * Owns the user-folder list and their ordered membership, write-through to
 * the DB v7 tables (data/userFoldersRepo). Kept SEPARATE from libraryStore
 * on purpose: the library store mirrors the device scan and is replace-
 * wholesale on every sync, while user folders are pure app data that must
 * survive every resync untouched (the architecture split the «ظبط
 * المعامارية» pass asked for).
 *
 * `videoIds` are the RAW membership ids in add order; screens filter them
 * through domain/userFolders.usableFolderVideoIds against the library map
 * (missing/hidden videos drop out of the grid exactly like they do in
 * feeds, and reappear if they come back).
 */

type UserFolderSummary = {
  id: string;
  name: string;
  icon: UserFolderIcon;
  createdAt: number;
  videoIds: string[];
};

type UserFoldersState = {
  hydrated: boolean;
  userFolders: UserFolderSummary[];

  hydrate: () => Promise<void>;
  /** Creates a folder (sanitized name, chosen icon) and returns its id. */
  createUserFolder: (
    name: string,
    icon: UserFolderIcon,
    videoIds: string[],
  ) => Promise<string | null>;
  /** Appends non-member ids; returns how many were actually added. */
  addToUserFolder: (folderId: string, videoIds: string[]) => Promise<number>;
  removeFromUserFolder: (folderId: string, videoIds: string[]) => Promise<void>;
  /** true = saved; false = empty name or the write failed (nothing changed). */
  renameUserFolder: (folderId: string, name: string) => Promise<boolean>;
  setUserFolderIcon: (folderId: string, icon: UserFolderIcon) => Promise<boolean>;
  deleteUserFolder: (folderId: string) => Promise<void>;
  /** 8.0.4 — moves a folder one step in THIS session's list and saves the
   *  order (settings key only). false = edge, busy or the save failed (the
   *  list is unchanged then). */
  moveUserFolder: (folderId: string, direction: 'up' | 'down') => Promise<boolean>;
  /**
   * 8.2.0 — saves a WHOLE visible order (the drag-and-drop drop on the folders
   * grid). false = busy or the save failed; the list is unchanged then.
   */
  saveOrder: (ids: readonly string[]) => Promise<boolean>;
  /** G-02 — a relink changed a video's asset id (file moved/renamed on the
   *  device, or an app-only video returned to the gallery): swap the id
   *  inside every folder's ordered membership so «مجلداتي» never silently
   *  loses a video. Pure memory sync — the DB rows were already re-pointed
   *  inside the relink transaction (videosRepo). */
  relinkVideoId: (oldId: string, newId: string) => void;
};

function logFolderFailure(where: string, error: unknown): void {
  const err = toError(error);
  appendErrorLog({
    message: `[userFolders] ${where}: ${err.message}`,
    stack: err.stack,
    at: Date.now(),
  });
}

function rowToSummary(row: UserFolderRow, videoIds: string[]): UserFolderSummary {
  return {
    id: row.id,
    name: row.name,
    icon: parseUserFolderIcon(row.icon),
    createdAt: row.created_at,
    videoIds,
  };
}

/** One reorder at a time: a second tap while a save is in flight is ignored. */
let movingFolder = false;

export const useUserFoldersStore = create<UserFoldersState>()((set, get) => ({
  hydrated: false,
  userFolders: [],

  hydrate: async () => {
    try {
      const db = await openDatabase();
      const [folders, items] = await Promise.all([
        userFoldersRepo.getAllUserFolders(db),
        userFoldersRepo.getAllUserFolderItems(db),
      ]);
      const byFolder = new Map<string, string[]>();
      for (const item of items) {
        const list = byFolder.get(item.folder_id);
        if (list) {
          list.push(item.video_id);
        } else {
          byFolder.set(item.folder_id, [item.video_id]);
        }
      }
      // 8.0.4: the saved order. A failed read keeps the default (newest first).
      const orders = await loadUserFolderOrders().catch((error: unknown) => {
        logFolderFailure('order', error);
        return { real: [] as string[], decoy: [] as string[] };
      });
      set({
        hydrated: true,
        userFolders: orderUserFolders(
          folders.map((f) => rowToSummary(f, byFolder.get(f.id) ?? [])),
          [...orders.real, ...orders.decoy],
        ),
      });
    } catch (error) {
      logFolderFailure('hydrate', error);
      set({ hydrated: true, userFolders: [] });
    }
  },

  createUserFolder: async (name, icon, videoIds) => {
    const clean = sanitizeUserFolderName(name);
    if (!clean) {
      return null;
    }
    const row: UserFolderRow = {
      id: newUserFolderId(isDecoySession()),
      name: clean,
      icon: icon ?? DEFAULT_USER_FOLDER_ICON,
      created_at: Date.now(),
    };
    try {
      const db = await openDatabase();
      await userFoldersRepo.createUserFolder(db, row, videoIds);
      set({
        userFolders: [rowToSummary(row, [...videoIds]), ...get().userFolders],
      });
      return row.id;
    } catch (error) {
      logFolderFailure(`create (${clean})`, error);
      return null;
    }
  },

  addToUserFolder: async (folderId, videoIds) => {
    const existing = new Set(get().userFolders.find((f) => f.id === folderId)?.videoIds ?? []);
    const fresh = videoIds.filter((id) => !existing.has(id));
    if (fresh.length === 0) {
      return 0;
    }
    try {
      const db = await openDatabase();
      await userFoldersRepo.addUserFolderVideos(db, folderId, fresh);
    } catch (error) {
      logFolderFailure(`add (${folderId})`, error);
      return 0;
    }
    set({
      userFolders: get().userFolders.map((f) =>
        f.id === folderId ? { ...f, videoIds: [...f.videoIds, ...fresh] } : f,
      ),
    });
    return fresh.length;
  },

  removeFromUserFolder: async (folderId, videoIds) => {
    if (videoIds.length === 0) {
      return;
    }
    try {
      const db = await openDatabase();
      await userFoldersRepo.removeUserFolderVideos(db, folderId, videoIds);
    } catch (error) {
      logFolderFailure(`remove (${folderId})`, error);
      return;
    }
    const dropped = new Set(videoIds);
    set({
      userFolders: get().userFolders.map((f) =>
        f.id === folderId ? { ...f, videoIds: f.videoIds.filter((id) => !dropped.has(id)) } : f,
      ),
    });
  },

  renameUserFolder: async (folderId, name) => {
    const clean = sanitizeUserFolderName(name);
    if (!clean) {
      return false;
    }
    try {
      const db = await openDatabase();
      await userFoldersRepo.renameUserFolder(db, folderId, clean);
    } catch (error) {
      logFolderFailure(`rename (${folderId})`, error);
      return false;
    }
    set({
      userFolders: get().userFolders.map((f) => (f.id === folderId ? { ...f, name: clean } : f)),
    });
    return true;
  },

  setUserFolderIcon: async (folderId, icon) => {
    try {
      const db = await openDatabase();
      await userFoldersRepo.setUserFolderIcon(db, folderId, icon);
    } catch (error) {
      logFolderFailure(`icon (${folderId})`, error);
      return false;
    }
    set({
      userFolders: get().userFolders.map((f) => (f.id === folderId ? { ...f, icon } : f)),
    });
    return true;
  },

  deleteUserFolder: async (folderId) => {
    try {
      const db = await openDatabase();
      await userFoldersRepo.deleteUserFolder(db, folderId);
    } catch (error) {
      logFolderFailure(`delete (${folderId})`, error);
      return;
    }
    set({ userFolders: get().userFolders.filter((f) => f.id !== folderId) });
  },

  saveOrder: async (ids) => {
    // 8.2.0 — the drag-and-drop drop: the whole visible order, persisted to the
    // same key the up/down path writes (real and decoy stay separate).
    if (movingFolder) {
      return false;
    }
    const decoy = isDecoySession();
    movingFolder = true;
    try {
      await saveUserFolderOrder(decoy, [...ids]);
    } catch (error) {
      logFolderFailure('save order', error);
      return false;
    } finally {
      movingFolder = false;
    }
    const all = get().userFolders;
    const rank = new Map(ids.map((id, i) => [id, i]));
    const reordered = all
      .filter((f) => rank.has(f.id))
      .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    set({ userFolders: [...reordered, ...all.filter((f) => !rank.has(f.id))] });
    return true;
  },

  moveUserFolder: async (folderId, direction) => {
    if (movingFolder) {
      return false;
    }
    const decoy = isDecoySession();
    const visible = visibleUserFolders(get().userFolders, decoy);
    const nextIds = moveFolderId(
      visible.map((f) => f.id),
      folderId,
      direction,
    );
    if (!nextIds) {
      return false;
    }
    movingFolder = true;
    try {
      await saveUserFolderOrder(decoy, nextIds);
    } catch (error) {
      logFolderFailure(`move (${folderId})`, error);
      return false;
    } finally {
      movingFolder = false;
    }
    const all = get().userFolders;
    const rank = new Map(nextIds.map((id, i) => [id, i]));
    const reordered = all
      .filter((f) => rank.has(f.id))
      .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    set({ userFolders: [...reordered, ...all.filter((f) => !rank.has(f.id))] });
    return true;
  },

  relinkVideoId: (oldId, newId) => {
    if (oldId === newId) {
      return;
    }
    let changed = false;
    const userFolders = get().userFolders.map((f) => {
      if (!f.videoIds.includes(oldId)) {
        return f;
      }
      changed = true;
      // Mirror the DB's UPDATE OR IGNORE + DELETE semantics: when the new id
      // is already a member it keeps its own position (the old row is simply
      // dropped); otherwise the new id takes over the old id's slot, so the
      // folder's add order survives the relink untouched.
      const videoIds = f.videoIds.includes(newId)
        ? f.videoIds.filter((id) => id !== oldId)
        : f.videoIds.map((id) => (id === oldId ? newId : id));
      return { ...f, videoIds };
    });
    if (changed) {
      set({ userFolders });
    }
  },
}));

/** The folders THIS session may see (real vs decoy). Subscribes to both the
 *  store and the session flag so a session switch re-renders at once. */
export function useVisibleUserFolders(): UserFolderSummary[] {
  const all = useUserFoldersStore((s) => s.userFolders);
  const decoyActive = useDecoyStore((s) => s.active);
  return useMemo(() => visibleUserFolders(all, decoyActive), [all, decoyActive]);
}

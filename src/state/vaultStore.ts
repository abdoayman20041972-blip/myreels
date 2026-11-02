import { create } from 'zustand';
import type { VaultKind } from '../domain/mediaVault';
import { listVaultEntries, type VaultEntry } from '../services/mediaVault';

/**
 * v3.5 — vault listing store (folder cards + vault screens).
 *
 * The vault keeps NO database rows (the library DB is video-only by design),
 * so the listing is a plain directory read. It is refreshed on app boot, on
 * vault-screen focus and after every import/delete — cheap (one dir.list()
 * per area) and always consistent with the file system.
 */
type VaultState = {
  images: VaultEntry[];
  files: VaultEntry[];
  imagesLoaded: boolean;
  filesLoaded: boolean;

  /** Re-reads one area's directory and stores the sorted entries. */
  refresh: (kind: VaultKind) => VaultEntry[];
  /** Re-reads both areas (boot + after imports). */
  refreshAll: () => void;
};

export const useVaultStore = create<VaultState>()((set, get) => ({
  images: [],
  files: [],
  imagesLoaded: false,
  filesLoaded: false,

  refresh: (kind) => {
    const entries = listVaultEntries(kind);
    if (kind === 'images') {
      const unchanged =
        get().imagesLoaded &&
        entries.length === get().images.length &&
        entries.every((e, i) => e.uri === get().images[i].uri);
      if (!unchanged) {
        set({ images: entries, imagesLoaded: true });
      } else {
        set({ imagesLoaded: true });
      }
    } else {
      const unchanged =
        get().filesLoaded &&
        entries.length === get().files.length &&
        entries.every((e, i) => e.uri === get().files[i].uri);
      if (!unchanged) {
        set({ files: entries, filesLoaded: true });
      } else {
        set({ filesLoaded: true });
      }
    }
    return entries;
  },

  refreshAll: () => {
    get().refresh('images');
    get().refresh('files');
  },
}));

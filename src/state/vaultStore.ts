import { create } from 'zustand';
import type { VaultKind } from '../domain/mediaVault';
import { listVaultEntries, type VaultEntry } from '../services/mediaVault';

/**
 * v3.5 — vault listing store (folder card + vault screen).
 *
 * The vault keeps NO database rows (the library DB is video-only by design),
 * so the listing is a plain directory read. It is refreshed on app boot, on
 * vault-screen focus and after every import/delete — cheap (one dir.list())
 * and always consistent with the file system.
 */
type VaultState = {
  images: VaultEntry[];
  imagesLoaded: boolean;

  /** Re-reads the directory and stores the sorted entries. */
  refresh: (kind: VaultKind) => VaultEntry[];
  /** Re-reads the vault (boot + after imports). */
  refreshAll: () => void;
};

export const useVaultStore = create<VaultState>()((set, get) => ({
  images: [],
  imagesLoaded: false,

  refresh: (kind) => {
    const entries = listVaultEntries(kind);
    const unchanged =
      get().imagesLoaded &&
      entries.length === get().images.length &&
      entries.every((e, i) => e.uri === get().images[i].uri);
    if (!unchanged) {
      set({ images: entries, imagesLoaded: true });
    } else {
      set({ imagesLoaded: true });
    }
    return entries;
  },

  refreshAll: () => {
    get().refresh('images');
  },
}));

import { create } from 'zustand';

/**
 * Prompt 5 — is THIS session a decoy session? In-memory only, never persisted:
 * a cold start always begins as a real session behind the lock, and a decoy
 * session ends the moment the real PIN is entered or the process dies.
 */
type DecoyState = {
  active: boolean;
  /** Bumped AFTER the library was rebuilt for a session switch (feeds rebuild on it). */
  epoch: number;
  setActive: (active: boolean) => void;
  bumpEpoch: () => void;
};

export const useDecoyStore = create<DecoyState>()((set) => ({
  active: false,
  epoch: 0,
  setActive: (active) => set({ active }),
  bumpEpoch: () => set((s) => ({ epoch: s.epoch + 1 })),
}));

export function isDecoySession(): boolean {
  return useDecoyStore.getState().active;
}

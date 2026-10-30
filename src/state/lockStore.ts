import { create } from 'zustand';

/**
 * v2.1 — app lock state. `locked` is decided at boot (cold start with the
 * lock enabled) and on resume (per the timeout policy in domain/lockLogic).
 */
type LockState = {
  locked: boolean;
  setLocked: (locked: boolean) => void;
};

export const useLockStore = create<LockState>()((set) => ({
  locked: false,
  setLocked: (locked) => set({ locked }),
}));

export const lockStore = {
  getState: useLockStore.getState,
  setState: useLockStore.setState,
};

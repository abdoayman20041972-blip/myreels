import { create } from 'zustand';

export type FacadeKind = 'calculator' | 'notes' | 'weather';

/** In-memory only: a process restart always lands on the facade decision. */
type FacadeState = {
  active: boolean;
  kind: FacadeKind | null;
  /** The hidden long press asked for the normal lock input. */
  revealLock: boolean;
  engage: (kind: FacadeKind) => void;
  dismiss: () => void;
  setRevealLock: (on: boolean) => void;
};

export const useFacadeStore = create<FacadeState>()((set) => ({
  active: false,
  kind: null,
  revealLock: false,
  engage: (kind) => set({ active: true, kind, revealLock: false }),
  dismiss: () => set({ active: false, revealLock: false }),
  setRevealLock: (on) => set({ revealLock: on }),
}));

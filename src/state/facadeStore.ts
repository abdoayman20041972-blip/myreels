import { create } from 'zustand';
import type { FacadeKind } from '@/domain/uiTypes';

export type { FacadeKind };

/** In-memory only: a process restart always lands on the facade decision. */
type FacadeState = {
  /** The user turned the disguise on (setting). */
  enabled: boolean;
  active: boolean;
  kind: FacadeKind | null;
  /** The hidden long press asked for the normal lock input. */
  revealLock: boolean;
  setEnabled: (on: boolean) => void;
  engage: (kind: FacadeKind) => void;
  dismiss: () => void;
  setRevealLock: (on: boolean) => void;
};

export const useFacadeStore = create<FacadeState>()((set) => ({
  enabled: false,
  active: false,
  kind: null,
  revealLock: false,
  setEnabled: (enabled) => set({ enabled }),
  engage: (kind) => set({ active: true, kind, revealLock: false }),
  dismiss: () => set({ active: false, revealLock: false }),
  setRevealLock: (on) => set({ revealLock: on }),
}));

/** True while a fake app is what the screen shows (real UI is covered). */
export function facadeCovering(): boolean {
  const s = useFacadeStore.getState();
  return s.active && !s.revealLock;
}

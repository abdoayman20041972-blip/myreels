import { create } from 'zustand';
import type { FacadeKind } from '@/domain/uiTypes';
import { facadeArmUntil, isFacadeArmed } from '@/domain/facadeArm';

export type { FacadeKind };

/** In-memory only: a process restart always lands on the facade decision. */
type FacadeState = {
  /** The user turned the disguise on (setting). */
  enabled: boolean;
  active: boolean;
  kind: FacadeKind | null;
  /** The hidden long press asked for the normal lock input. */
  revealLock: boolean;
  /** The "123" key is armed until this time (0 = not armed). The key gates
   *  BOTH entry paths: typing the real secret and the hidden long press. */
  keyUntil: number;
  armKey: (now: number) => void;
  clearKey: () => void;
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
  keyUntil: 0,
  armKey: (now) => set({ keyUntil: facadeArmUntil(now) }),
  clearKey: () => set({ keyUntil: 0 }),
  setEnabled: (enabled) => set({ enabled }),
  engage: (kind) => set({ active: true, kind, revealLock: false, keyUntil: 0 }),
  dismiss: () => set({ active: false, revealLock: false, keyUntil: 0 }),
  setRevealLock: (on) => set({ revealLock: on }),
}));

/** True while a fake app is what the screen shows (real UI is covered). */
export function facadeCovering(): boolean {
  const s = useFacadeStore.getState();
  return s.active && !s.revealLock;
}

/** Whether the 123 key is currently armed. */
export function facadeKeyArmed(now: number = Date.now()): boolean {
  return isFacadeArmed(useFacadeStore.getState().keyUntil, now);
}

/** True when armed; ALWAYS clears the key (one try per key). */
export function consumeFacadeKey(now: number = Date.now()): boolean {
  const armed = facadeKeyArmed(now);
  useFacadeStore.getState().clearKey();
  return armed;
}

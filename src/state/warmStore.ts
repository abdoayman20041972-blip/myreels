import { create } from 'zustand';

/**
 * 8.2.0 — is the first video being prepared behind the lock screen?
 *
 * A tiny store on purpose: the lock screen reads it, and the lock screen must
 * NOT import the playback window (that pulls the decrypt engine and the
 * encrypted-thumbnail cache into every lock-screen test and every cold start of
 * the gate). playbackWindow writes it; the gate only reads.
 */
export type WarmPhase = 'idle' | 'decrypting' | 'ready';

type WarmState = {
  id: string | null;
  phase: WarmPhase;
  setWarm: (id: string | null, phase: WarmPhase) => void;
};

export const useWarmStore = create<WarmState>()((set) => ({
  id: null,
  phase: 'idle',
  setWarm: (id, phase) => set({ id, phase }),
}));

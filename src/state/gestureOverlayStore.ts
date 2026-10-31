import { create } from 'zustand';

/**
 * v3.3 — seek-bubble state, ISOLATED from the item's React state.
 *
 * Even throttled to ~12 Hz, a seek drag re-rendered the WHOLE VideoItem
 * (player tree, info block, action rail) on every preview update. Keeping
 * the preview here means only the tiny SeekBubble leaf re-renders during a
 * drag; VideoItem subscribes to the derived `seek != null` bit for the
 * center play icon, which flips twice per gesture instead of 12 times a
 * second.
 */

export type SeekPreviewState = { fromMs: number; targetMs: number } | null;

type GestureOverlayState = {
  /** Non-null while a horizontal seek drag is active. */
  seek: SeekPreviewState;
  setSeek: (seek: SeekPreviewState) => void;
};

export const useGestureOverlayStore = create<GestureOverlayState>()((set) => ({
  seek: null,
  setSeek: (seek) => set({ seek }),
}));

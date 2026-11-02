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
 *
 * v3.6 — `hold` is the live press-and-hold boost rate (null = not holding).
 * The gesture itself moved to the feed-level PowerGestureLayer; this store
 * keeps the "2x" pill an isolated leaf exactly like the seek bubble.
 */

export type SeekPreviewState = { fromMs: number; targetMs: number } | null;

type GestureOverlayState = {
  /** Non-null while a horizontal seek drag is active. */
  seek: SeekPreviewState;
  setSeek: (seek: SeekPreviewState) => void;
  /** The boost rate while a press-and-hold is live (e.g. 2), else null. */
  hold: number | null;
  setHold: (rate: number | null) => void;
};

export const useGestureOverlayStore = create<GestureOverlayState>()((set) => ({
  seek: null,
  setSeek: (seek) => set({ seek }),
  hold: null,
  setHold: (rate) => set({ hold: rate }),
}));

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

type SeekPreviewState = { fromMs: number; targetMs: number } | null;

type GestureOverlayState = {
  /** Non-null while a horizontal seek drag is active. */
  seek: SeekPreviewState;
  setSeek: (seek: SeekPreviewState) => void;
  /** The boost rate while a press-and-hold is live (e.g. 2), else null. */
  hold: number | null;
  setHold: (rate: number | null) => void;
  /** v6.10.x (تقرير المرحلة 4، V-05) — true while the surface that owns the
   *  active video is zoomed past 1.01. Published by ZoomableVideo so the
   *  feed-level power gestures (seek / hold) can refuse to start — a
   *  zoom-pan or a two-finger pinch must never become a scrub or a boost. */
  isZoomed: boolean;
  setZoomed: (zoomed: boolean) => void;
};

export const useGestureOverlayStore = create<GestureOverlayState>()((set) => ({
  seek: null,
  setSeek: (seek) => set({ seek }),
  hold: null,
  setHold: (rate) => set({ hold: rate }),
  isZoomed: false,
  setZoomed: (zoomed) =>
    set((s) => {
      // Same-value sets skip the notification (a pan updates values ~60/s).
      if (s.isZoomed === zoomed) {
        return s;
      }
      return { isZoomed: zoomed };
    }),
}));

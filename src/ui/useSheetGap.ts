import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, Platform, useWindowDimensions, View } from 'react-native';
import * as KeyboardController from 'react-native-keyboard-controller';
import { sheetGapReading, sheetReferenceHeight } from '../domain/keyboardLift';
import { useBottomInset } from './useBottomInset';

const { KeyboardEvents } = KeyboardController;

/** Re-measure delays (ms) after the sheet opens (a Modal slides in for ~300 ms). */
export const SHEET_GAP_CHECK_MS = [0, 120, 240, 400, 600, 900, 1300];
/** After a keyboard HIDE the panel is still sliding back: first check after most of the animation. */
export const SHEET_GAP_HIDE_CHECK_MS = [350, 500, 700, 1000];
/** A reading counts only when a second one within 1 dp, at least this long after, agrees (panel at rest). */
export const SHEET_GAP_STABLE_MS = 80;

type ViewInstance = ComponentRef<typeof View>;

const SHOW_EVT = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE_EVT = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

type KbShared = { height: { value: number }; progress: { value: number } };
const noKb = (): KbShared | null => null;
// Module constant: the hook identity never changes, so the call order is stable.
const useKbShared: () => KbShared | null =
  (KeyboardController as unknown as { useReanimatedKeyboardAnimation?: () => KbShared })
    .useReanimatedKeyboardAnimation ?? noKb;

/**
 * 8.0.4: the vertical translate (dp, negative = up) that KeyboardStickyView
 * is applying to the panel RIGHT NOW (height + interpolated offset), read from
 * keyboard-controller's own shared values. A panel measurement taken while the
 * keyboard is up or animating is corrected by it, so the RESTING position is
 * recovered even then. null = unknown (library missing).
 */
export function useStickyTranslate(
  openedRef: RefObject<number>,
  closed = 0,
): () => number | null {
  const shared = useKbShared();
  const sharedRef = useRef(shared);
  sharedRef.current = shared;
  return useRef((): number | null => {
    const s = sharedRef.current;
    if (!s) {
      return null;
    }
    const h = s.height.value;
    const p = Math.min(1, Math.max(0, s.progress.value));
    if (!Number.isFinite(h) || !Number.isFinite(p)) {
      return null;
    }
    return h + closed + p * ((openedRef.current ?? 0) - closed);
  }).current;
}

/**
 * 8.0.2/8.0.4: the distance (dp) between the bottom of the measured view (the
 * sheet PANEL since 8.0.4) and the bottom of the screen at REST. Sheet adds it
 * to the keyboard offset (so the panel lands on the keyboard whatever its
 * resting distance) and paints it with the panel colour.
 *
 * Rules:
 * - A reading counts only when STABLE: two readings within 1 dp, at least
 *   SHEET_GAP_STABLE_MS apart. A Modal sliding in, or a panel following the
 *   keyboard, never produces two equal readings, so a mid-animation value is
 *   never latched (review M1).
 * - Every reading is corrected by the live sticky translate (readTranslate),
 *   so a keyboard that is already up (autofocus) still yields the resting
 *   distance; with no translate source the keyboard-up case is skipped (M2).
 * - Once a good value is held, NO reading is taken while the keyboard is up.
 * - Measured on open, on keyboard HIDE (settled delays), and on window size
 *   change. A rejected reading never replaces a held good value.
 * - Reference height: the screen, or the window itself in split-screen
 *   (sheetReferenceHeight). All dp; nothing here is px.
 * - 0 while disabled/closed.
 */
export function useSheetGap(
  ref: RefObject<ViewInstance | null>,
  enabled: boolean,
  readTranslate?: () => number | null,
): number {
  const [gap, setGap] = useState(0);
  const win = useWindowDimensions();
  const navBar = useBottomInset();
  const navRef = useRef(0);
  navRef.current = Platform.OS === 'android' ? navBar : 0;
  const winRef = useRef(win.height);
  winRef.current = win.height;
  const translateRef = useRef(readTranslate);
  translateRef.current = readTranslate;
  const remeasure = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let alive = true;
    let hasGood = false;
    let kbVisible = false;
    let candidate: { value: number; at: number } | null = null;
    const blocked = (): boolean => kbVisible && hasGood;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const measure = (): void => {
      if (blocked()) {
        return;
      }
      ref.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        if (!alive || blocked()) {
          return;
        }
        const t = translateRef.current?.() ?? null;
        if (t == null && kbVisible) {
          return; // cannot undo the keyboard's lift: no reading
        }
        const refHeight = sheetReferenceHeight(
          Dimensions.get('screen').height,
          winRef.current,
          navRef.current,
        );
        const reading = sheetGapReading(refHeight, y - (t ?? 0), h);
        if (reading == null) {
          candidate = null;
          return;
        }
        const now = Date.now();
        if (candidate && Math.abs(candidate.value - reading) <= 1) {
          if (now - candidate.at >= SHEET_GAP_STABLE_MS) {
            hasGood = true;
            candidate = null;
            setGap(reading);
          }
        } else {
          candidate = { value: reading, at: now };
        }
      });
    };
    const schedule = (delays: readonly number[] = SHEET_GAP_CHECK_MS): void => {
      timers.forEach(clearTimeout);
      candidate = null;
      timers = delays.map((ms) => setTimeout(measure, ms));
    };
    remeasure.current = () => schedule();
    const show = Keyboard.addListener(SHOW_EVT, (e) => {
      kbVisible = e?.endCoordinates?.height > 0 || kbVisible;
    });
    // keyboard-controller fires keyboardWillShow when the animation STARTS.
    const kcWill = KeyboardEvents?.addListener?.('keyboardWillShow', () => {
      kbVisible = true;
    });
    const hide = Keyboard.addListener(HIDE_EVT, () => {
      kbVisible = false;
      schedule(SHEET_GAP_HIDE_CHECK_MS);
    });
    const open = Keyboard.metrics?.();
    kbVisible = !!open && open.height > 0;
    schedule();
    return () => {
      alive = false;
      remeasure.current = null;
      timers.forEach(clearTimeout);
      show.remove();
      kcWill?.remove();
      hide.remove();
      setGap(0);
    };
  }, [ref, enabled]);

  // Rotation / split-screen: the closed-state value may be stale.
  useEffect(() => {
    remeasure.current?.();
  }, [win.width, win.height]);

  return enabled ? gap : 0;
}

/**
 * 8.0.2: keyboard-controller 1.22.7 (PR #1731 landed after it, first in
 * 1.23.1) reports progress 1 for a zero-height Android keyboard (floating
 * Gboard / hardware-keyboard toolbar), so `offset.opened` would push the
 * panel DOWN under the navigation bar. While keyboard-controller's OWN event
 * reports height 0 this returns true and Sheet uses opened = 0 (the closed
 * offset). A missing/non-numeric height never counts as floating (the lift
 * stays on). Reset on hide and on close.
 */
export function useFloatingKeyboard(enabled: boolean): boolean {
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    if (!enabled || !KeyboardEvents?.addListener) {
      return undefined;
    }
    const show = KeyboardEvents.addListener('keyboardDidShow', (e) => {
      setFloating(typeof e?.height === 'number' && e.height === 0);
    });
    const hide = KeyboardEvents.addListener('keyboardDidHide', () => setFloating(false));
    return () => {
      show.remove();
      hide.remove();
      setFloating(false);
    };
  }, [enabled]);
  return enabled && floating;
}

/**
 * 8.2.0 — the keyboard's height in dp, 0 while it is closed.
 *
 * A lifted sheet needs this because KeyboardStickyView only sets POSITION: it
 * slides the panel up by the keyboard, but the panel keeps its old size, so a
 * panel taller than the space left above the keyboard hangs off the top of the
 * screen (and its content, sized to the panel, is what gets clipped). The cap
 * the caller derives from this number is what makes the sheet SIZE to the room
 * it actually has.
 *
 * Android reports the height INCLUDING the navigation bar, so callers must not
 * add the inset again. If the window already resized (adjustResize), the root
 * is smaller AND this is non-zero; the cap takes the smaller of the two, which
 * over-shrinks at worst (the body scrolls) and never clips.
 */
export function useKeyboardHeightPx(enabled: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!enabled || !KeyboardEvents?.addListener) {
      return undefined;
    }
    const show = KeyboardEvents.addListener(SHOW_EVT, (e) => {
      setHeight(typeof e?.height === 'number' ? e.height : 0);
    });
    const hide = KeyboardEvents.addListener(HIDE_EVT, () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
      setHeight(0);
    };
  }, [enabled]);
  return enabled ? height : 0;
}

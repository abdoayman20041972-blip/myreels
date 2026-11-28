import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, Platform, useWindowDimensions, View } from 'react-native';
import { KeyboardEvents } from 'react-native-keyboard-controller';
import { sheetGapReading, sheetReferenceHeight } from '../domain/keyboardLift';
import { useBottomInset } from './useBottomInset';

/** Re-measure delays (ms) after the sheet opens or the keyboard hides. */
export const SHEET_GAP_CHECK_MS = [0, 150, 500, 900];
/** After a keyboard HIDE the panel is still sliding back for ~300 ms: only settled readings count. */
export const SHEET_GAP_HIDE_CHECK_MS = [400, 700, 1000];

type ViewInstance = ComponentRef<typeof View>;

const SHOW_EVT = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE_EVT = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

/**
 * 8.0.2/8.0.4: the distance (dp) between the bottom of the measured view (the
 * sheet PANEL since 8.0.4) and the bottom of the screen. Sheet adds it to the
 * keyboard offset (so the panel lands on the keyboard whatever its resting
 * distance) and paints it with the panel colour.
 *
 * Rules (review M1/M2/L1):
 * - Measured on open, on keyboard HIDE, and on window size change (rotation,
 *   split-screen). NOT while the keyboard is up: the closed-state value is
 *   held, so a window that shrinks with the keyboard can never replace it.
 *   (Only when the keyboard is already up at open time, and no value is held
 *   yet, one reading is accepted.)
 * - A rejected reading (see sheetGapReading) never replaces a held good value.
 * - Reference height: the screen, or the window itself in split-screen
 *   (sheetReferenceHeight). All dp; nothing here is px.
 * - 0 while disabled/closed.
 */
export function useSheetGap(ref: RefObject<ViewInstance | null>, enabled: boolean): number {
  const [gap, setGap] = useState(0);
  const win = useWindowDimensions();
  const navBar = useBottomInset();
  const navRef = useRef(0);
  navRef.current = Platform.OS === 'android' ? navBar : 0;
  const winRef = useRef(win.height);
  winRef.current = win.height;
  const remeasure = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let alive = true;
    let hasGood = false;
    let kbVisible = false;
    // Only a keyboard that was ALREADY up when the sheet opened may give one reading.
    let openedWithKb = false;
    const blocked = (): boolean => kbVisible && (hasGood || !openedWithKb);
    let timers: ReturnType<typeof setTimeout>[] = [];
    const measure = (): void => {
      if (blocked()) {
        return;
      }
      ref.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        if (!alive || blocked()) {
          return;
        }
        const refHeight = sheetReferenceHeight(
          Dimensions.get('screen').height,
          winRef.current,
          navRef.current,
        );
        const reading = sheetGapReading(refHeight, y, h);
        if (reading != null) {
          hasGood = true;
          setGap(reading);
        }
      });
    };
    const schedule = (delays: readonly number[] = SHEET_GAP_CHECK_MS): void => {
      timers.forEach(clearTimeout);
      timers = delays.map((ms) => setTimeout(measure, ms));
    };
    remeasure.current = () => schedule();
    const show = Keyboard.addListener(SHOW_EVT, (e) => {
      kbVisible = e?.endCoordinates?.height > 0 || kbVisible;
    });
    // keyboard-controller fires keyboardWillShow when the animation STARTS:
    // from then on no mid-animation reading may be latched (review N1).
    const kcWill = KeyboardEvents?.addListener?.('keyboardWillShow', () => {
      kbVisible = true;
    });
    const hide = Keyboard.addListener(HIDE_EVT, () => {
      kbVisible = false;
      schedule(SHEET_GAP_HIDE_CHECK_MS);
    });
    const open = Keyboard.metrics?.();
    kbVisible = !!open && open.height > 0;
    openedWithKb = kbVisible;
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

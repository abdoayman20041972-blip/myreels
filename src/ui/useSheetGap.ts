import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, Platform, View } from 'react-native';
import { sheetGapFor } from '../domain/keyboardLift';

/** Re-measure delays (ms) after the keyboard shows or the sheet opens. */
export const SHEET_GAP_CHECK_MS = [0, 150, 500];

type ViewInstance = ComponentRef<typeof View>;

/**
 * 8.0.2: the distance (dp) between the bottom of the sheet's container and
 * the physical screen bottom, measured with measureInWindow. It is > 0 for the
 * inline notes sheet (the feed frame stops above the docked tab-bar slot) and
 * 0 for Modal sheets (own full-screen window). Sheet adds it to the keyboard
 * offset (no double lift: that was the gap above the keyboard) and paints it
 * with the panel colour (the sheet reaches the screen bottom). 0 while
 * disabled/closed; a reading that fails the sanity checks in sheetGapFor is 0.
 */
export function useSheetGap(ref: RefObject<ViewInstance | null>, enabled: boolean): number {
  const [gap, setGap] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let alive = true;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const measure = (): void => {
      ref.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        if (alive) {
          setGap(sheetGapFor(Dimensions.get('screen').height, y, h));
        }
      });
    };
    const schedule = (): void => {
      timers.forEach(clearTimeout);
      timers = SHEET_GAP_CHECK_MS.map((ms) => setTimeout(measure, ms));
    };
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, schedule);
    const hide = Keyboard.addListener(hideEvt, schedule);
    // Opening (also when the keyboard is already up: no show event comes).
    schedule();
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      show.remove();
      hide.remove();
      setGap(0);
    };
  }, [ref, enabled]);

  return enabled ? gap : 0;
}

/**
 * 8.0.2: keyboard-controller 1.22.7 (PR #1731 landed after it, first in
 * 1.23.1) reports progress 1 for a zero-height Android keyboard (floating
 * Gboard / hardware-keyboard toolbar), so `offset.opened` would push the
 * panel DOWN under the navigation bar. While the keyboard shows with height 0
 * this returns true and Sheet uses opened = 0 (the closed offset). Reset on
 * hide and on close. Units: dp everywhere (RN keyboard events, measureInWindow
 * and Dimensions are all dp; nothing here is in px).
 */
export function useFloatingKeyboard(enabled: boolean): boolean {
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, (e) => {
      setFloating(!(e?.endCoordinates?.height > 0));
    });
    const hide = Keyboard.addListener(hideEvt, () => setFloating(false));
    return () => {
      show.remove();
      hide.remove();
      setFloating(false);
    };
  }, [enabled]);
  return enabled && floating;
}

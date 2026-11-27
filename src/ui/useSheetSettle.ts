import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, Platform, View } from 'react-native';
import { keyboardTopFor, settleCorrectionFor } from '../domain/keyboardLift';
import { useBottomInset } from './useBottomInset';

/** Settle checks (ms) after the keyboard shows, once its animation is done. */
export const SETTLE_CHECK_MS = [350, 700, 1100];

type ViewInstance = ComponentRef<typeof View>;

/**
 * 8.0.1: measured closed-loop fix for the strip of video that could show
 * between a keyboard-lifted sheet and the keyboard. After the keyboard is up
 * it measures where the panel REALLY ends and returns the extra lift (dp)
 * that makes the panel end exactly at the keyboard's top edge. 0 while the
 * keyboard is closed or when disabled.
 */
export function useSheetSettle(ref: RefObject<ViewInstance | null>, enabled: boolean): number {
  const [correction, setCorrection] = useState(0);
  const corrRef = useRef(0);
  const navBar = useBottomInset();
  const navRef = useRef(0);
  navRef.current = Platform.OS === 'android' ? navBar : 0;

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let height: number | null = null;
    let screenY = 0;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const clear = (): void => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    const apply = (v: number): void => {
      corrRef.current = v;
      setCorrection(v);
    };
    const check = (): void => {
      const h = height;
      const node = ref.current;
      if (h == null || !node) {
        return;
      }
      node.measureInWindow((_x: number, y: number, _w: number, ph: number) => {
        if (height !== h) {
          return;
        }
        const kbTop = keyboardTopFor(Dimensions.get('screen').height, h + navRef.current, screenY);
        const next = settleCorrectionFor(corrRef.current, y + ph, kbTop);
        if (next !== corrRef.current) {
          apply(next);
        }
      });
    };
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const begin = (kbHeight: number, kbScreenY: number): void => {
      height = Math.max(0, kbHeight);
      screenY = kbScreenY;
      clear();
      timers = SETTLE_CHECK_MS.map((ms) => setTimeout(check, ms));
    };
    const show = Keyboard.addListener(showEvt, (e) => {
      begin(e.endCoordinates.height, e.endCoordinates.screenY ?? 0);
    });
    // The keyboard may already be up when the sheet appears (no show event).
    const open = Keyboard.metrics?.();
    if (open && open.height > 0) {
      begin(open.height, open.screenY ?? 0);
    }
    const hide = Keyboard.addListener(hideEvt, () => {
      height = null;
      clear();
      apply(0);
    });
    return () => {
      clear();
      show.remove();
      hide.remove();
      // Closed sheet or disabled: the next opening starts from 0.
      corrRef.current = 0;
      setCorrection(0);
    };
  }, [ref, enabled]);

  return enabled ? correction : 0;
}

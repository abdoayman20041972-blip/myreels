import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, Platform, View } from 'react-native';

/** Re-measure delays (ms) after the keyboard shows, while the window settles. */
export const KEYBOARD_REMEASURE_MS = [80, 200, 400];

/** The host instance type behind a <View> (RN 0.88: View is a function). */
type ViewInstance = ComponentRef<typeof View>;

/**
 * v2.1 — self-correcting manual keyboard lift for Android edge-to-edge,
 * where KeyboardAvoidingView does not reliably lift a Modal's content.
 *
 * Returns the extra px the content must move up so its bottom edge sits
 * `extra` px above the keyboard. It measures the REAL overlap, so it is 0
 * when the window already resized (no double lift) and > 0 when it did not.
 *
 * v6.2 — the "reset to 0 when disabled" call moved OUT of the effect (the
 * react-hooks/set-state-in-effect rule is an ERROR now): the raw keyboard
 * overlap lives in state and the return value derives it — a disabled hook
 * is simply 0, no reset dance needed.
 */
export function useKeyboardLift(
  ref: RefObject<ViewInstance | null>,
  enabled: boolean,
  extra = 16,
): number {
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    let keyboardTop: number | null = null;
    let keyboardHeight = 0;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const clearTimers = (): void => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    // Measures the panel's wrapper against the keyboard's top edge NOW. The
    // window may resize AFTER the show event (adjustResize in the main
    // window), so one early measurement is either too big (a gap above the
    // keyboard) or too small (the field under the keyboard). It is repeated
    // while the keyboard settles, each run replacing the last.
    const measure = (): void => {
      if (keyboardTop == null) {
        return;
      }
      const top = keyboardTop;
      const node = ref.current;
      if (!node) {
        setOverlap(keyboardHeight + extra);
        return;
      }
      node.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        if (keyboardTop === top) {
          setOverlap(Math.max(0, y + h - top) + extra);
        }
      });
    };
    const show = Keyboard.addListener(showEvt, (e) => {
      keyboardTop = e.endCoordinates.screenY;
      keyboardHeight = e.endCoordinates.height;
      clearTimers();
      measure();
      timers = KEYBOARD_REMEASURE_MS.map((ms) => setTimeout(measure, ms));
    });
    const hide = Keyboard.addListener(hideEvt, () => {
      keyboardTop = null;
      clearTimers();
      setOverlap(0);
    });
    return () => {
      clearTimers();
      show.remove();
      hide.remove();
    };
  }, [ref, enabled, extra]);

  return enabled ? overlap : 0;
}

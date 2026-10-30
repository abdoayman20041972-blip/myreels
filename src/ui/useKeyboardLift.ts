import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, Platform, View } from 'react-native';

/** The host instance type behind a <View> (RN 0.88: View is a function). */
type ViewInstance = ComponentRef<typeof View>;

/**
 * v2.1 — self-correcting manual keyboard lift for Android edge-to-edge,
 * where KeyboardAvoidingView does not reliably lift a Modal's content.
 *
 * Returns the extra px the content must move up so its bottom edge sits
 * `extra` px above the keyboard. It measures the REAL overlap, so it is 0
 * when the window already resized (no double lift) and > 0 when it did not.
 */
export function useKeyboardLift(
  ref: RefObject<ViewInstance | null>,
  enabled: boolean,
  extra = 16,
): number {
  const [lift, setLift] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setLift(0);
      return;
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, (e) => {
      const node = ref.current;
      if (!node) {
        setLift(e.endCoordinates.height + extra);
        return;
      }
      node.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        setLift(Math.max(0, y + h - e.endCoordinates.screenY) + extra);
      });
    });
    const hide = Keyboard.addListener(hideEvt, () => setLift(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [ref, enabled, extra]);

  return lift;
}

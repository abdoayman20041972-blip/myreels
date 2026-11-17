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
    const show = Keyboard.addListener(showEvt, (e) => {
      const node = ref.current;
      if (!node) {
        setOverlap(e.endCoordinates.height + extra);
        return;
      }
      node.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        setOverlap(Math.max(0, y + h - e.endCoordinates.screenY) + extra);
      });
    });
    const hide = Keyboard.addListener(hideEvt, () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [ref, enabled, extra]);

  return enabled ? overlap : 0;
}

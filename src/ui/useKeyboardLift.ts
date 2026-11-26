import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type Context,
  type RefObject,
} from 'react';
import { Dimensions, Keyboard, Platform, View } from 'react-native';
import * as SafeArea from 'react-native-safe-area-context';
import { keepVisibleLift, keyboardLiftFor, keyboardTopFor } from '../domain/keyboardLift';

/** A missing export (partial test mocks) falls back to a private null context. */
const insetsContext: Context<{ bottom: number } | null> =
  (SafeArea.SafeAreaInsetsContext as Context<{ bottom: number } | null> | undefined) ??
  createContext<{ bottom: number } | null>(null);

/** Re-measure delays (ms) after the keyboard shows, while the window settles. */
export const KEYBOARD_REMEASURE_MS = [80, 200, 400, 700];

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
  /** v7.2.1 — the field that MUST end up above the keyboard (the input row).
   *  Measured where it really is, so a wrong geometry estimate can no longer
   *  leave it hidden: the lift is raised until this field clears the keyboard. */
  keepVisible?: RefObject<ViewInstance | null>,
  /** v7.2.1 — optional one-line report of the numbers used (diagnostics). */
  onDebug?: (line: string) => void,
): number {
  const [overlap, setOverlapState] = useState(0);
  const overlapRef = useRef(0);
  const setOverlap = (value: number): void => {
    overlapRef.current = value;
    setOverlapState(value);
  };
  const debugRef = useRef(onDebug);
  debugRef.current = onDebug;
  const insets = useContext(insetsContext);
  const navBarRef = useRef(0);
  navBarRef.current = Platform.OS === 'android' ? (insets?.bottom ?? 0) : 0;

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    let keyboardHeight: number | null = null;
    let eventScreenY = 0;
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
      if (keyboardHeight == null) {
        return;
      }
      const height = keyboardHeight;
      const node = ref.current;
      const screenH = Dimensions.get('screen').height;
      const extent = height + navBarRef.current;
      const kbTop = keyboardTopFor(screenH, extent, eventScreenY);
      const finish = (wrapLift: number, wrapBottom: number): void => {
        const row = keepVisible?.current;
        if (!row) {
          setOverlap(wrapLift);
          debugRef.current?.(`lift=${Math.round(wrapLift)} wrapBottom=${Math.round(wrapBottom)} kbTop=${Math.round(kbTop)}`);
          return;
        }
        row.measureInWindow((_rx: number, ry: number, _rw: number, rh: number) => {
          if (keyboardHeight !== height) {
            return;
          }
          const rowLift = keepVisibleLift(overlapRef.current, ry + rh, kbTop, 12);
          const next = Math.max(wrapLift, rowLift);
          setOverlap(next);
          debugRef.current?.(
            `lift=${Math.round(next)} (wrap ${Math.round(wrapLift)}, row ${Math.round(rowLift)}) rowBottom=${Math.round(ry + rh)} kbTop=${Math.round(kbTop)} scr=${Math.round(screenH)}`,
          );
        });
      };
      if (!node) {
        finish(keyboardLiftFor(extent, 0, extra), screenH);
        return;
      }
      node.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        if (keyboardHeight === height) {
          finish(keyboardLiftFor(extent, screenH - (y + h), extra), y + h);
        }
      });
    };
    const show = Keyboard.addListener(showEvt, (e) => {
      keyboardHeight = Math.max(0, e.endCoordinates.height);
      eventScreenY = e.endCoordinates.screenY ?? 0;
      debugRef.current?.(`KB show h=${Math.round(keyboardHeight)} y=${Math.round(eventScreenY)} nav=${Math.round(navBarRef.current)}`);
      clearTimers();
      measure();
      timers = KEYBOARD_REMEASURE_MS.map((ms) => setTimeout(measure, ms));
    });
    const hide = Keyboard.addListener(hideEvt, () => {
      keyboardHeight = null;
      clearTimers();
      setOverlap(0);
      debugRef.current?.('KB hide');
    });
    return () => {
      clearTimers();
      show.remove();
      hide.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, enabled, extra, keepVisible]);

  return enabled ? overlap : 0;
}

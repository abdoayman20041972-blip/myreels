import { createContext, useContext, useEffect, useState, type Context } from 'react';
import { Keyboard, Platform } from 'react-native';
import * as SafeArea from 'react-native-safe-area-context';

/**
 * v7.0.6 — the soft keyboard's extent FROM THE SCREEN BOTTOM (dp), for
 * bottom-docked panels that must ride just above it.
 *
 * Why a plain height instead of the old measured overlap (useKeyboardLift,
 * v6.8.2): under Expo 58 / RN 0.88 edge-to-edge a Modal's Dialog window has
 * decorFitsSystemWindows=false, so SOFT_INPUT_ADJUST_RESIZE never resizes it
 * — the IME simply paints OVER the dialog. A bottom-docked panel therefore
 * has to be translated up by EXACTLY the keyboard extent, deterministically.
 * The measured overlap came out as 0 inside sheets because RN 0.88 reports
 * screenY from the ACTIVITY's visible frame, which still ends at the screen
 * bottom when the IME belongs to the DIALOG's window (it only shrinks for
 * the window that owns the keyboard — that is why the same math works for
 * the folders screen in the main window).
 *
 * The nav-bar compensation: RN 0.88's Android event height is
 * `imeInsets.bottom - systemBars.bottom` (ReactRootView.kt), i.e. the part
 * of the keyboard ABOVE the navigation bar. Adding the bottom safe-area
 * inset back restores the full distance from the screen bottom to the
 * keyboard's top edge, so the panel lands flush on the keyboard.
 *
 * The insets come from the CONTEXT, not useSafeAreaInsets: several test
 * suites mock this package with a partial shape that has no
 * SafeAreaInsetsContext export, so a missing export falls back to a private
 * null context (compensation 0) instead of crashing on useContext(undefined).
 *
 * Listeners stay attached for the component's whole life while `enabled`
 * (NOT gated on sheet visibility): a keyboardDidHide that fires while its
 * sheet is closed must not be missed, or the sheet would reopen with a
 * stale lift. State is only ever written from event callbacks, so the
 * set-state-in-effect rule holds; a disabled hook simply derives 0.
 */
type SafeAreaInsets = { top: number; bottom: number; left: number; right: number };

const insetsContext: Context<SafeAreaInsets | null> =
  SafeArea.SafeAreaInsetsContext ?? createContext<SafeAreaInsets | null>(null);

export function useKeyboardHeight(enabled = true): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, (e) => {
      setHeight(Math.max(0, Math.round(e.endCoordinates.height)));
    });
    const hide = Keyboard.addListener(hideEvt, () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);

  const insets = useContext(insetsContext);
  const navBar = Platform.OS === 'android' ? (insets?.bottom ?? 0) : 0;
  return enabled && height > 0 ? height + navBar : 0;
}

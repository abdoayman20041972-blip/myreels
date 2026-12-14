import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type PropsWithChildren,
  type RefObject,
} from 'react';
import {
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type DimensionValue,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { absoluteFill, colors, radius } from './theme';
import { strings } from './strings.ar';
import { ToastHost } from './Toast';
import { useBottomInset } from './useBottomInset';
import { sheetMaxHeight } from '@/domain/keyboardLift';
import { useFloatingKeyboard, useKeyboardHeightPx, useSheetGap, useStickyTranslate } from './useSheetGap';

/** Bottom padding while the keyboard is up: the keyboard already covers the
 *  system inset, so the usual 24 + inset left a ~60dp blank band between the
 *  field and the keyboard. 0 now: the panel's content ends exactly at the
 *  keyboard's top edge (the remaining 8 dp was the visible gap). */
export const KEYBOARD_PADDING = 0;

type SheetProps = PropsWithChildren<{
  visible: boolean;
  onClose: () => void;
  /** v6.5.2 — a FIXED panel height (e.g. '80%') for sheets whose body
   *  must flex (the video pickers): a content-sized sheet (maxHeight only)
   *  gives a `flex: 1` child nothing to resolve against, so the grid
   *  collapses to zero height on Android and the list never shows. */
  height?: DimensionValue;
  /** v7.0.6 — while the soft keyboard is up, translate the WHOLE panel up
   *  by exactly the keyboard extent, so the sheet stays a bottom sheet that
   *  rides just above the keyboard (the field is never covered). This
   *  replaces v7.0.1's anchorTop, which docked the panel to the TOP of the
   *  screen while typing; and v6.8.2's measured-overlap offset, which came
   *  out as 0 inside the dialog (see useKeyboardHeight for why). Style-only:
   *  nothing remounts, so the keyboard never dismisses itself mid-typing. */
  keyboardLift?: boolean;
  /** v7.0.0 — wrap the dialog in its OWN gesture root, for sheets that
   *  contain react-native-gesture-handler gestures. UNUSED since v7.0.7
   *  (the pattern sheet dropped it — its grid draws through the classic
   *  responder system, and an RNGH root inside the Dialog window is a
   *  coordinate wild card); the opt-in stays for future sheets that really
   *  need RNGH inside a modal. Text-input sheets must never grow one
   *  (the extra root was the prime suspect for the comment field never
   *  raising the keyboard). */
  gestures?: boolean;
  /** v7.0.8 — render INSIDE the app window instead of an Android Modal (a
   *  separate Dialog window). For text-input sheets: the keyboard belongs to
   *  the window of the focused field, and the Dialog window is what made the
   *  comments keyboard appear and vanish. In the main window the keyboard
   *  behaves like every other screen (the folders search works there). The
   *  parent must be a full-area container (the feed screen root). The panel
   *  rises by the MEASURED overlap with the keyboard (useKeyboardLift). */
  inline?: boolean;
  /** v7.2.1 — inline mode: the field that must always end up above the
   *  keyboard (see useKeyboardLift). */
  keepVisibleRef?: RefObject<ComponentRef<typeof View> | null>;
  /** Wrap the content in a vertical ScrollView so a sheet taller than its
   *  82% cap scrolls instead of being clipped at the screen edge (the More
   *  sheet's video info lost its last rows). Only for sheets with no
   *  drag/draw gestures and no flex:1 body. */
  scroll?: boolean;
  /** 8.1.0 — false turns the panel-gap measurement and the filler off (see the
   *  comment in Sheet). Default true. */
  measureGap?: boolean;
}>;

/**
 * Bottom sheet: drag handle, backdrop tap to close, Android back closes the sheet first (plan 6.6).
 */
export function Sheet({
  visible,
  onClose,
  height,
  keyboardLift = false,
  gestures = false,
  inline = false,
  keepVisibleRef,
  scroll = false,
  measureGap = true,
  children,
}: SheetProps): React.JSX.Element | null {
  const bottomInset = useBottomInset();
  const wrapRef = useRef<ComponentRef<typeof View>>(null);
  const panelRef = useRef<ComponentRef<typeof View>>(null);
  // 8.0.4: the resting distance from the PANEL's bottom edge to the screen
  // bottom, measured for every lifted sheet (inline and Modal). The 8.0.3
  // diagnostic on the realme C25Y (Android 11) showed panels resting 47.5 to
  // 118 dp above the screen bottom (wrapper bottom = 800, panel bottom 752.5 /
  // 722.5 / 682) and the lift undershooting by exactly that distance minus 40.
  const openedRef = useRef(0);
  const readTranslate = useStickyTranslate(openedRef);
  // 8.1.0: The measureGap prop set to false (the two password sheets only) turns the
  // measurement and the filler off: on the realme C25Y the measured gap and the
  // panel-coloured filler cut their confirm button (flat cut, band of exactly
  // the measured gap, with and without the keyboard). They use the 8.0.2/8.0.3
  // offset 24 + inset - KEYBOARD_PADDING. The content (about 246 dp) is far
  // below the 82% cap, so no overflow is expected (device-unverified).
  const gapBelow = useSheetGap(panelRef, keyboardLift && visible && measureGap, readTranslate);
  const floatingKb = useFloatingKeyboard(keyboardLift && visible);
  // 8.2.0 — KeyboardStickyView sets POSITION, not size. A panel taller than the
  // space above the keyboard therefore hangs off the top and its last rows are
  // clipped at the bottom edge. The cap below sizes it to the room it has.
  const keyboardPx = useKeyboardHeightPx(keyboardLift && visible);
  const [rootHeight, setRootHeight] = useState(0);
  const onRootLayout = useCallback((event: LayoutChangeEvent) => {
    setRootHeight(event.nativeEvent.layout.height);
  }, []);
  const openedOffset = floatingKb ? 0 : 24 + bottomInset - KEYBOARD_PADDING + gapBelow;
  openedRef.current = openedOffset;
  useEffect(() => {
    if (!visible) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  if (!visible) {
    return null;
  }

  const body = scroll ? (
    <ScrollView
      style={styles.scrollBody}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      bounces={false}
      contentContainerStyle={styles.scrollContent}
    >
      {children}
    </ScrollView>
  ) : (
    children
  );

  // The visible space the panel may occupy: the root's own height, minus the
  // keyboard when it is up, minus a small top margin (domain/keyboardLift).
  const cap = keyboardLift
    ? sheetMaxHeight({ rootHeight, keyboardHeight: keyboardPx })
    : null;

  const panel = (
    <View
      ref={panelRef}
      collapsable={false}
      testID="sheet-panel"
      style={[
        styles.sheet,
        height != null && { height },
        cap != null && { maxHeight: cap },
        { paddingBottom: 24 + bottomInset },
      ]}
    >
      {body}
      {gapBelow > 0 ? (
        // 8.0.2: the container stops above the docked tab-bar slot; paint that
        // band with the panel colour so the sheet reaches the screen bottom.
        <View
          pointerEvents="none"
          testID="sheet-bottom-fill"
          style={[styles.bottomFill, { height: gapBelow }]}
        />
      ) : null}
    </View>
  );
  // v7.3.3 — keyboard lift by react-native-keyboard-controller: the panel
  // follows the REAL keyboard animation frame by frame (native insets), so it
  // never opens flush and then jumps, never starts high from a stale
  // measurement, and no timer/measure loop is involved. It also tracks the
  // keyboard inside a Modal's own window. The opened offset lets the content
  // sit KEYBOARD_PADDING above the keyboard instead of 24 + inset.
  const lifted = keyboardLift ? (
    <KeyboardStickyView offset={{ closed: 0, opened: openedOffset }}>
      {panel}
    </KeyboardStickyView>
  ) : (
    panel
  );

  if (inline) {
    return (
      <View ref={wrapRef} onLayout={onRootLayout} style={styles.inlineRoot} collapsable={false}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={strings.close} />
        {lifted}
      </View>
    );
  }

  const Root = gestures ? GestureHandlerRootView : View;

  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {/* L-01 — on Android a Modal renders in its OWN system Dialog window,
          OUTSIDE the app's single GestureHandlerRootView (_layout). RNGH
          gestures (PatternGrid's Pan) therefore received no touches inside
          sheets: the pattern could never be drawn in settings. A gesture
          root HERE gives the dialog its own — but ONLY for the sheets that
          ask for it (`gestures`): v7.0.0 stopped wrapping the text-input
          sheets (comments, rename, folders, password) in it. */}
      <Root style={styles.root} onLayout={onRootLayout}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={strings.close} />
        {lifted}
        {/* Deep-audit P1-2 — Android renders this Modal in its own system
            Dialog window ABOVE the app window: toasts fired while the sheet
            is open (comment length cap, add-to-folder failures, renames…)
            used to paint BEHIND the dialog, invisible. ToastHost layers
            itself — this (newest) mount paints, the root one yields. */}
        <ToastHost />
      </Root>
    </Modal>
  );
}

export function SheetHandle(): React.JSX.Element {
  return (
    <View style={styles.handleRow}>
      <View style={styles.handle} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'transparent',
  },
  inlineRoot: {
    ...absoluteFill,
    justifyContent: 'flex-end',
    zIndex: 100,
    elevation: 100,
  },
  backdrop: {
    ...absoluteFill,
    backgroundColor: colors.sheetBackdrop,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    maxHeight: '82%',
    paddingBottom: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  bottomFill: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
  },
  scrollBody: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingBottom: 8,
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
  },
});

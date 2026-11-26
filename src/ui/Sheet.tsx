import { useEffect, useRef, type ComponentRef, type PropsWithChildren, type RefObject } from 'react';
import {
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type DimensionValue,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { absoluteFill, colors, radius } from './theme';
import { strings } from './strings.ar';
import { ToastHost } from './Toast';
import { useKeyboardHeight } from './useKeyboardHeight';
import { useKeyboardLift } from './useKeyboardLift';
import { useBottomInset } from './useBottomInset';

/** Bottom padding while the keyboard is up: the keyboard already covers the
 *  system inset, so the usual 24 + inset left a ~60dp blank band between the
 *  field and the keyboard. */
export const KEYBOARD_PADDING = 8;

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
  /** v7.2.1 — inline mode: receives a line with the numbers behind the lift. */
  onKeyboardDebug?: (line: string) => void;
  /** Wrap the content in a vertical ScrollView so a sheet taller than its
   *  82% cap scrolls instead of being clipped at the screen edge (the More
   *  sheet's video info lost its last rows). Only for sheets with no
   *  drag/draw gestures and no flex:1 body. */
  scroll?: boolean;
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
  onKeyboardDebug,
  scroll = false,
  children,
}: SheetProps): React.JSX.Element | null {
  // v7.0.6 — keyboard extent (0 when hidden). Listeners live for the whole
  // component lifetime (a hide event fired while the sheet is closed must
  // not be missed), and the LIFT applies only while the sheet is visible.
  const bottomInset = useBottomInset();
  const keyboard = useKeyboardHeight(keyboardLift);
  const lift = visible && keyboardLift && !inline ? keyboard : 0;
  // v7.0.8 — inline mode: measure the UNtransformed full-area wrapper (its
  // bottom edge is where the panel rests) against the keyboard's top edge.
  const wrapRef = useRef<ComponentRef<typeof View>>(null);
  const inlineLift = useKeyboardLift(
    wrapRef,
    inline && keyboardLift && visible,
    0,
    keepVisibleRef,
    onKeyboardDebug,
  );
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

  if (inline) {
    return (
      <View ref={wrapRef} style={styles.inlineRoot} collapsable={false}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={strings.close} />
        <View
          testID="sheet-panel"
          style={[
            styles.sheet,
            height != null && { height },
            { paddingBottom: inlineLift > 0 ? KEYBOARD_PADDING : 24 + bottomInset },
            // v7.3.2 — the lift is a real LAYOUT margin, not a transform. The
            // field inside is focused when the lift lands (~50 ms after the
            // tap), and a transform on its ancestor was the one thing that
            // changed at the exact moment the field lost focus («الكيبورد
            // يظهر ثم يختفي»). A margin moves the panel the way
            // KeyboardAvoidingView does, which Android handles with focus kept.
            inlineLift > 0 && { marginBottom: inlineLift },
          ]}
        >
          {body}
        </View>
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
      <Root style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={strings.close} />
        <View
          testID="sheet-panel"
          style={[
            styles.sheet,
            height != null && { height },
            { paddingBottom: lift > 0 ? KEYBOARD_PADDING : 24 + bottomInset },
            lift > 0 && { transform: [{ translateY: -lift }] },
          ]}
        >
          {body}
        </View>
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

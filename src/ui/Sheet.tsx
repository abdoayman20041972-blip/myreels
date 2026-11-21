import { useEffect, type PropsWithChildren } from 'react';
import { BackHandler, Modal, Pressable, StyleSheet, View, type DimensionValue } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { absoluteFill, colors, radius } from './theme';
import { strings } from './strings.ar';
import { ToastHost } from './Toast';

type SheetProps = PropsWithChildren<{
  visible: boolean;
  onClose: () => void;
  /** v6.5.2 — a FIXED panel height (e.g. '80%') for sheets whose body
   *  must flex (the video pickers): a content-sized sheet (maxHeight only)
   *  gives a `flex: 1` child nothing to resolve against, so the grid
   *  collapses to zero height on Android and the list never shows. */
  height?: DimensionValue;
  /** v6.8.2 — lifts the WHOLE PANEL by this many px (keyboard avoidance).
   *  Unlike padding inside the sheet, a translate can never push the bottom
   *  rows past the modal's maxHeight and clip them out of sight — the
   *  comments input used to disappear behind the keyboard on short screens. */
  offset?: number;
  /** v7.0.0 — wrap the dialog in its OWN gesture root. Only the pattern
   *  sheet needs it (PatternGrid's Pan). Every other sheet is plain touch +
   *  text input, and the extra root wrapped around ALL sheets since v6.10.2
   *  is the prime suspect for the comment field never raising the keyboard. */
  gestures?: boolean;
  /** v7.0.1 — while a text field has focus, dock the panel to the TOP of the
   *  screen. The soft keyboard can then never cover it, whatever the window
   *  insets / keyboard events do on this device (they proved unreliable
   *  inside an Android Dialog). */
  anchorTop?: boolean;
}>;

/**
 * Bottom sheet: drag handle, backdrop tap to close, Android back closes the sheet first (plan 6.6).
 */
export function Sheet({
  visible,
  onClose,
  height,
  offset = 0,
  gestures = false,
  anchorTop = false,
  children,
}: SheetProps): React.JSX.Element | null {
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
      <Root style={[styles.root, anchorTop && styles.rootTop]}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityLabel={strings.close}
        />
        <View
          style={[
            styles.sheet,
            height != null && { height },
            anchorTop && styles.sheetTop,
            offset > 0 && { transform: [{ translateY: -offset }] },
          ]}
        >
          {children}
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
  rootTop: {
    justifyContent: 'flex-start',
  },
  sheetTop: {
    marginTop: 40,
    borderRadius: radius.sheet,
    paddingBottom: 12,
  },
  backdrop: {
    ...absoluteFill,
    backgroundColor: colors.sheetBackdrop,
  },
  sheet: {
    backgroundColor: colors.elevated,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    maxHeight: '82%',
    paddingBottom: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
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

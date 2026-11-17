import { useEffect, type PropsWithChildren } from 'react';
import { BackHandler, Modal, Pressable, StyleSheet, View, type DimensionValue } from 'react-native';
import { absoluteFill, colors, radius } from './theme';
import { strings } from './strings.ar';

type SheetProps = PropsWithChildren<{
  visible: boolean;
  onClose: () => void;
  /** v6.5.2 — a FIXED panel height (e.g. '80%') for sheets whose body
   *  must flex (the video pickers): a content-sized sheet (maxHeight only)
   *  gives a `flex: 1` child nothing to resolve against, so the grid
   *  collapses to zero height on Android and the list never shows. */
  height?: DimensionValue;
}>;

/**
 * Bottom sheet: drag handle, backdrop tap to close, Android back closes the sheet first (plan 6.6).
 */
export function Sheet({ visible, onClose, height, children }: SheetProps): React.JSX.Element | null {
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

  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityLabel={strings.close}
        />
        <View style={[styles.sheet, height != null && { height }]}>{children}</View>
      </View>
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

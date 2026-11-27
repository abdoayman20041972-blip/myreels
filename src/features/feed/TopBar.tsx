import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { playerColors as colors, feedLayout, overlay, spacing } from '@/ui/theme';

/**
 * Top bar (v2.1 redesign): ONLY the speed chip (when ≠ 1x) and the mute
 * button, as 40dp translucent circles/pills at the physical top-LEFT of the
 * feed item. The folder name moved to the bottom info block (VideoInfo).
 *
 * v6.7 — STATUS-BAR CLEARANCE: the old insets.top + 8 left the mute chip
 * glued to the system status bar on notch devices; the gap is now a full
 * 16dp so the control reads as floating below the bar, not touching it.
 *
 * v7.4 — user ask: the mute button and the touch-lock button SWAP sides
 * (mute to the physical left, lock to the right) and both drop a little
 * (feedLayout.topControlsDrop).
 *
 * `direction: 'ltr'` + `justifyContent: 'flex-start'` pins the controls to the
 * physical left edge even under the RTL locale.
 */
type TopBarProps = {
  muted: boolean;
  onMutePress: () => void;
  /** 8.0.1 — touch lock: the button is dead (and the touch passes through). */
  locked?: boolean;
};

export function TopBar({ muted, onMutePress, locked = false }: TopBarProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.row, { paddingTop: insets.top + spacing.lg + feedLayout.topControlsDrop }]}
      pointerEvents={locked ? 'none' : 'box-none'}
    >
      <View style={styles.actions} pointerEvents="box-none">
        <Pressable
          disabled={locked}
          onPress={onMutePress}
          style={styles.iconButton}
          hitSlop={14}
          accessibilityRole="button"
          accessibilityLabel={muted ? strings.a11yUnmuteButton : strings.a11yMuteButton}
        >
          <Icon name={muted ? 'volume-mute' : 'volume-high'} size={22} color={colors.text} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    direction: 'ltr', // physical top-left regardless of the RTL locale
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: overlay.glass,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});

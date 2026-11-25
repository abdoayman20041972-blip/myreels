import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { playerColors as colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * Top bar (v2.1 redesign): ONLY the speed chip (when ≠ 1x) and the mute
 * button, as 40dp translucent circles/pills at the physical top-RIGHT of the
 * feed item. The folder name moved to the bottom info block (VideoInfo).
 *
 * v6.7 — STATUS-BAR CLEARANCE: the old insets.top + 8 left the mute chip
 * glued to the system status bar on notch devices; the gap is now a full
 * 16dp so the control reads as floating below the bar, not touching it.
 *
 * `direction: 'ltr'` + `justifyContent: 'flex-end'` pins the controls to the
 * physical right edge even under the RTL locale.
 */
type TopBarProps = {
  playbackRate: number;
  muted: boolean;
  onSpeedPress: () => void;
  onMutePress: () => void;
};

export function TopBar({
  playbackRate,
  muted,
  onSpeedPress,
  onMutePress,
}: TopBarProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.row, { paddingTop: insets.top + spacing.lg }]}
      pointerEvents="box-none"
    >
      <View style={styles.actions} pointerEvents="box-none">
        {playbackRate !== 1 ? (
          <Pressable
            style={styles.chip}
            onPress={onSpeedPress}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={strings.a11ySpeedChip}
          >
            <Text style={styles.chipText}>{playbackRate}x</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={onMutePress}
          style={styles.iconButton}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={muted ? strings.a11yUnmuteButton : strings.a11yMuteButton}
        >
          <Icon name={muted ? 'volume-mute' : 'volume-high'} size={22} />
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
    direction: 'ltr', // physical top-right regardless of the RTL locale
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  chip: {
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipText: {
    direction: 'ltr',
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});

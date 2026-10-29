import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * Top bar: folder-name pill (left in screen space), speed chip + mute at the
 * right (plan 6.2). Speed chip shows the rate only when it is not 1x.
 *
 * `direction: 'ltr'` keeps the physical order (pill left, controls right) even
 * under the RTL locale — plan 6.2 demands "left to right in screen space",
 * while flexDirection 'row' would flip on Arabic devices (manifest has
 * android:supportsRtl="true"). Arabic text inside the pill still renders RTL
 * (per-paragraph bidi), only the container order is pinned.
 */
type TopBarProps = {
  folderName: string | null;
  playbackRate: number;
  muted: boolean;
  onSpeedPress: () => void;
  onMutePress: () => void;
};

export function TopBar({
  folderName,
  playbackRate,
  muted,
  onSpeedPress,
  onMutePress,
}: TopBarProps): React.JSX.Element | null {
  const insets = useSafeAreaInsets();
  if (!folderName) {
    return null;
  }
  return (
    <View style={[styles.row, { paddingTop: insets.top + spacing.sm }]} pointerEvents="box-none">
      <View style={styles.pill}>
        <Text numberOfLines={1} style={styles.pillText}>
          {folderName}
        </Text>
      </View>
      <View style={styles.actions} pointerEvents="box-none">
        {playbackRate !== 1 ? (
          <Pressable
            style={styles.chip}
            onPress={onSpeedPress}
            hitSlop={6}
            accessibilityLabel={strings.a11ySpeedChip}
          >
            <Text style={styles.chipText}>{playbackRate}x</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={onMutePress}
          style={styles.iconButton}
          accessibilityLabel={muted ? strings.a11yUnmuteButton : strings.a11yMuteButton}
        >
          <Icon name={muted ? 'volume-mute' : 'volume-high'} size={24} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    // Overlay at the TOP of the feed item. Must be absolute: it is rendered
    // in flow after a flex:1 video view, so a static position would push the
    // bar to the BOTTOM of the item and shrink the video (Yoga reserves the
    // bar's height before flex-grow).
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    direction: 'ltr',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.md,
  },
  pill: {
    flexShrink: 1,
    backgroundColor: 'rgba(18,18,20,0.65)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  pillText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  chip: {
    backgroundColor: 'rgba(28,28,31,0.8)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    minHeight: 32,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
  },
  iconButton: {
    width: hitTarget,
    height: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

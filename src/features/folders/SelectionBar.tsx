import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * v2.5 — bottom action bar shown while multi-select is active. Receives the
 * actions the calling screen computed (folder-aware); destructive actions
 * render in red. Rendered INSIDE the screen root above the grid content.
 */
export type SelectionAction = {
  key: string;
  label: string;
  icon: string; // Ionicons name
  destructive?: boolean;
  onPress: () => void;
};

type SelectionBarProps = {
  actions: SelectionAction[];
};

export function SelectionBar({ actions }: SelectionBarProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
      <View style={styles.row}>
        {actions.map((action) => (
          <Pressable
            key={action.key}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
            onPress={action.onPress}
            accessibilityLabel={action.label}
            hitSlop={4}
          >
            <Icon
              name={action.icon as never}
              size={22}
              color={action.destructive ? colors.danger : accent}
            />
            <Text
              style={[styles.actionText, action.destructive && styles.destructiveText]}
              numberOfLines={1}
              // G-04 — with flex:1 + minWidth:0 sharing a 360dp row across up
              // to five actions, the label may shrink instead of clipping.
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              {action.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.elevated,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingTop: spacing.md,
    paddingHorizontal: spacing.md,
    elevation: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    // G-04 (phase-5 audit) — five actions with minWidth:72 + gaps summed to
    // 416dp and overflowed 360dp screens, clipping the edge buttons. The
    // actions now SHARE the row (flex:1, minWidth:0, tight xs gap) so every
    // button always fits, whatever the screen width.
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  action: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: 56,
    paddingHorizontal: 2,
    borderRadius: radius.card,
  },
  actionPressed: {
    backgroundColor: colors.surface,
  },
  actionText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
  },
  destructiveText: {
    color: colors.danger,
  },
});

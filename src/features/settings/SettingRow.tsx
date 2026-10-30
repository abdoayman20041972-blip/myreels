import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Icon, type IconName } from '@/ui/Icon';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { colors, fonts, spacing } from '@/ui/theme';

/**
 * v2.1 — one settings row: a 36dp accent-tinted icon tile at the START, then
 * the label + hint, with the control at the END (Switch / chevron / custom).
 * A hairline divider runs between rows, inset by the icon tile width.
 *
 * Variants:
 * - switch: static row + trailing Switch
 * - action: whole row pressable + trailing chevron
 * - danger: action with an accent-red label
 * - info:   static row, no trailing control
 * - custom: static row + `control` node at the END
 */
export type SettingRowProps = {
  icon: IconName;
  label: string;
  hint?: string;
  variant?: 'switch' | 'action' | 'danger' | 'info' | 'custom';
  value?: boolean;
  onValueChange?: (next: boolean) => void;
  onPress?: () => void;
  control?: ReactNode;
  /** Omit the divider below (last row in a card). */
  last?: boolean;
  /** Tests find rows by label — keep it stable. */
  testID?: string;
};

export function SettingRow({
  icon,
  label,
  hint,
  variant = 'info',
  value,
  onValueChange,
  onPress,
  control,
  last = false,
  testID,
}: SettingRowProps): React.JSX.Element {
  const accent = useAccent();
  const pressable = variant === 'action' || variant === 'danger';

  const body = (
    <>
      <View style={[styles.tile, { backgroundColor: withAlpha(accent, 0.15) }]}>
        <Icon name={icon} size={20} color={accent} />
      </View>
      <View style={styles.textWrap}>
        <Text style={[styles.label, variant === 'danger' && { color: accent }]}>{label}</Text>
        {hint ? <Text style={styles.hint} numberOfLines={2}>{hint}</Text> : null}
      </View>
      {variant === 'switch' ? (
        <Switch
          value={value ?? false}
          onValueChange={onValueChange}
          trackColor={{ false: colors.disabled, true: accent }}
          thumbColor={colors.text}
        />
      ) : null}
      {variant === 'action' || variant === 'danger' ? (
        <Icon name="chevron-forward" size={18} color={colors.textSecondary} />
      ) : null}
      {variant === 'custom' ? control : null}
    </>
  );

  return (
    <View>
      {pressable ? (
        <Pressable
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={label}
          testID={testID}
        >
          {body}
        </Pressable>
      ) : (
        <View style={styles.row} accessible accessibilityLabel={label} testID={testID}>
          {body}
        </View>
      )}
      {last ? null : <View style={styles.divider} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  rowPressed: {
    backgroundColor: colors.elevated,
  },
  tile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  label: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
  hint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  /** Inset by the icon tile width (14 padding + 36 tile + 12 gap). */
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginStart: 62,
  },
});

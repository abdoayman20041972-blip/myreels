import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { colors, fonts, radius, spacing } from '@/ui/theme';

/**
 * v2.1 — one settings row: an accent-tinted icon tile at the START, then the
 * label + hint, with the control at the END (Switch / chevron / custom).
 *
 * v6.2 — RADICAL REDESIGN: the tile grew to a 40dp rounded-square chip with
 * its own tint, rows breathe at 68dp, the hint can show a live VALUE (e.g.
 * the current speed) in the tint color, the pressed state is a full-row
 * wash, and the divider insets by the chip. The Switch tracks take the row
 * tint so the whole row reads as one colored object.
 *
 * v6.5.3 — NO MORE HINT TRUNCATION: the hint wraps freely (no numberOfLines,
 * so no ellipsize «...» can cut a policy sentence like the daily-delete or
 * edge-gesture explanations), and the live-value badge moved UP to the label
 * line so the description below it always takes the FULL row width — the
 * «مكتوم» badge used to squeeze the mute row's hint into a sliver.
 *
 * Variants:
 * - switch: static row + trailing Switch
 * - action: whole row pressable + trailing chevron
 * - danger: action with an accent-red label
 * - info:   static row, no trailing control
 * - custom: static row + `control` node at the END
 */
type SettingRowProps = {
  icon: IconName;
  label: string;
  hint?: string;
  variant?: 'switch' | 'action' | 'danger' | 'info' | 'custom';
  value?: boolean;
  onValueChange?: (next: boolean) => void;
  onPress?: () => void;
  control?: ReactNode;
  /** The row's own tint for the icon tile (default: the accent). */
  tint?: string;
  /** A live VALUE shown at the END of the hint line (e.g. "1x", "3pt"). */
  valueText?: string;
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
  tint,
  valueText,
  last = false,
  testID,
}: SettingRowProps): React.JSX.Element {
  const accent = useAccent();
  const hue = tint ?? accent;
  const pressable = variant === 'action' || variant === 'danger';

  const body = (
    <>
      {/* v6.5 — the shared IconChip: follows the «شكل خلفيات الأيقونات»
          appearance setting (rounded / square / circle). */}
      <IconChip name={icon} size={20} side={40} tint={hue} iconColor={hue} />
      <View style={styles.textWrap}>
        {/* v6.5.3 — label + live-value badge on ONE line; the hint below
            gets the full text width (the old side-by-side layout squeezed
            long hints into an ellipsized sliver). */}
        <View style={styles.labelRow}>
          <Text style={[styles.label, variant === 'danger' && { color: '#FF6B7F' }]}>
            {label}
          </Text>
          {valueText != null ? (
            <View style={[styles.valueBadge, { backgroundColor: withAlpha(hue, 0.16) }]}>
              <Text style={[styles.valueBadgeText, { color: hue }]} numberOfLines={1}>
                {valueText}
              </Text>
            </View>
          ) : null}
        </View>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      {variant === 'switch' ? (
        <Switch
          value={value ?? false}
          onValueChange={onValueChange}
          trackColor={{ false: colors.disabled, true: hue }}
          thumbColor={colors.text}
        />
      ) : null}
      {/* v6.6 — RTL: the row's entry chevron points LEFT (‹) — the direction
          a tap deepens into a sub-page; > read as "go back" in RTL. */}
      {variant === 'action' || variant === 'danger' ? (
        <Icon name="chevron-back" size={18} color={colors.textTertiary} />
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
    minHeight: 68,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  rowPressed: {
    backgroundColor: colors.raised,
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 3,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 15.5,
    flexShrink: 1,
  },
  hint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  valueBadge: {
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  valueBadgeText: {
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  /** Inset by the icon tile width (16 padding + 40 tile + 12 gap). */
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginStart: 68,
  },
});

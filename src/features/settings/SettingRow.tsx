import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { brandViolet, colors, fonts, radius, spacing } from '@/ui/theme';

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
 * v6.7 — DESIGN-SYSTEM UNIFICATION: (1) every switch's ACTIVE track is the
 * primary brand violet now, not the row tint — «on» is one color app-wide
 * instead of a rainbow keyed to each row's icon; (2) `matchHintHeight` pads
 * a hint-less row with the hint's exact line box (a 16dp spacer + the 3dp
 * textWrap gap) so its height AND its label's position become identical to
 * the hinted rows around it (a bare label otherwise centers in the 68dp row
 * and reads as a shorter, misaligned row).
 *
 * v6.8 — DESTRUCTIVE ISOLATION: every `danger` row is fenced off with a
 * FULL-WIDTH divider ABOVE it (the row before it usually omits its own
 * divider as `last`), so «إزالة كلمة السر» / «إعادة تعيين سجل المشاهدة»
 * read as their own zone — the same treatment the video More-sheet gives
 * «حذف من الجهاز».
 *
 * v6.8.2 — FONT-SWAP SAFETY: the hint's pinned 16dp line box is now
 * RELATIVE to its font size (the matchHintHeight spacer follows the same
 * constant), and the label drops Android's font padding, so the four
 * families keep identical row heights.
 *
 * v6.10.2 (S-03) — NO MORE LABEL TRUNCATION: the label ellipsizes at TWO
 * lines now. The old `numberOfLines={1}` cut essential Arabic titles
 * mid-word on 360dp screens («إظهار المجلد الخفي في الم....», «مسموح —
 * الوصول الكامل للفيديو....»); the row's minHeight:68 + alignItems:
 * center let it grow to two lines smoothly, and only long labels ever
 * reach the second line anyway.
 *
 * v6.10.2 (S-04) — SWITCH VISIBILITY + ACCESSIBILITY: (1) the OFF thumb is
 * light gray on a darkened track (the old white-on-#55555B was near
 * invisible next to the violet ON state under RTL); (2) the row View no
 * longer swallows the whole subtree into one accessible node — only
 * `info` rows stay grouped, and a `switch` row's Switch carries its own
 * accessibilityLabel + checked state for TalkBack.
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
  /** v6.7 — pad a hint-less row to the exact height/label position of a
   * hinted row, for rows that sit among hinted siblings in one card. */
  matchHintHeight?: boolean;
  /** Tests find rows by label — keep it stable. */
  testID?: string;
};

/** v6.8.2 — the hint's type metrics: ONE source for the line box AND the
 * matchHintHeight spacer, so the two can never drift apart. */
const HINT_FONT_SIZE = 12;
const HINT_LINE_HEIGHT = HINT_FONT_SIZE * 1.35;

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
  matchHintHeight = false,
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
          <Text
            style={[styles.label, variant === 'danger' && { color: colors.danger }]}
            numberOfLines={2}
          >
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
        {hint ? (
          <Text style={styles.hint}>{hint}</Text>
        ) : matchHintHeight ? (
          // v6.7 — invisible spacer with the hint's exact line box: keeps a
          // hint-less row the same height as its hinted siblings and pins its
          // label to the same top offset instead of centering it.
          <View style={styles.hintSpacer} />
        ) : null}
      </View>
      {variant === 'switch' ? (
        <Switch
          value={value ?? false}
          onValueChange={onValueChange}
          // v6.10.2 (S-04) — the switch speaks for itself: label + live
          // checked state (the row View no longer groups the subtree).
          accessibilityLabel={label}
          accessibilityState={{ checked: Boolean(value) }}
          // v6.7 — ONE active color: the primary brand violet, regardless of
          // the row's icon tint (the per-row rainbow read as inconsistent).
          // v6.10.2 (S-04) — darker OFF track + gray OFF thumb: the old
          // white thumb on #55555B had almost no contrast against the page.
          trackColor={{ false: colors.raised, true: brandViolet }}
          thumbColor={value ? colors.onInk : colors.textTertiary}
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
      {/* v6.8 — a danger row opens its own fenced-off zone: the divider
          spans the card's full width so the isolation is unmistakable. */}
      {variant === 'danger' ? <View style={styles.topDivider} /> : null}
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
        // v6.10.2 (S-04) — only `info` rows group into one accessible node
        // (a static statement). switch/custom rows expose their interactive
        // controls directly so TalkBack can read AND operate them.
        <View
          style={styles.row}
          accessible={variant === 'info'}
          accessibilityLabel={variant === 'info' ? label : undefined}
          testID={testID}
        >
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
    includeFontPadding: false,
  },
  hint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: HINT_FONT_SIZE,
    // v6.8.2 — pinned 16 → relative (1.35×): follows the family's metrics.
    lineHeight: HINT_LINE_HEIGHT,
  },
  /** v6.7 — mirrors the hint's forced line box for matchHintHeight;
   *  v6.8.2 — reads the SAME constant the hint's lineHeight uses. */
  hintSpacer: {
    height: HINT_LINE_HEIGHT,
  },
  valueBadge: {
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  valueBadgeText: {
    fontFamily: fonts.bold,
    fontSize: 11,
    includeFontPadding: false,
  },
  /** Inset by the icon tile width (16 padding + 40 tile + 12 gap). */
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginStart: 68,
  },
  /** v6.8 — full-width divider ABOVE a danger row (the isolation fence). */
  topDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderStrong,
  },
});

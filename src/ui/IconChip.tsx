import { useMemo } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './Icon';
import { iconChipRadius } from '@/domain/iconStyle';
import { useSettingsStore } from '@/state/settingsStore';
import { withAlpha } from './theme';

/**
 * v6.5 — the shared TINTED ICON CHIP (the rounded square behind an icon).
 *
 * Settings rows, settings tiles and group headers each drew their own chip
 * inline; the iconChipStyle setting («شكل خلفيات الأيقونات») now has ONE
 * place to act: rounded (the v6.2 look) / square / circle. The geometry
 * lives in domain/iconStyle.iconChipRadius (pure, unit-tested).
 */
export function IconChip({
  name,
  size = 23,
  side = 44,
  tint,
  iconColor,
  style,
}: {
  name: IconName;
  /** Base (pre-scale) glyph size. */
  size?: number;
  /** Chip side length in dp. */
  side?: number;
  /** Chip background tint (hex). */
  tint: string;
  /** Glyph color; defaults to the tint. */
  iconColor?: string;
  style?: ViewStyle;
}): React.JSX.Element {
  const chipStyle = useSettingsStore((s) => s.iconChipStyle);
  const radius = useMemo(() => iconChipRadius(side, chipStyle), [side, chipStyle]);
  return (
    <View
      style={[
        styles.chip,
        {
          width: side,
          height: side,
          borderRadius: radius,
          backgroundColor: withAlpha(tint, 0.17),
        },
        style,
      ]}
    >
      <Icon name={name} size={size} color={iconColor ?? tint} />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

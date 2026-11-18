import { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './Icon';
import { iconChipGlyphCap, iconChipRadius } from '@/domain/iconStyle';
import { useSettingsStore } from '@/state/settingsStore';
import { withAlpha } from './theme';

/**
 * v6.5 — the shared TINTED ICON CHIP (the rounded square behind an icon).
 *
 * Settings rows, settings tiles and group headers each drew their own chip
 * inline; the iconChipStyle setting («شكل خلفيات الأيقونات») now has ONE
 * place to act: rounded (the v6.2 look) / square / circle. The geometry
 * lives in domain/iconStyle.iconChipRadius (pure, unit-tested).
 *
 * v6.8.2 — ONE chip everywhere: folder cards, «مجلداتي» rows, the folder
 * screens' headers, the add-to-folder/edit sheets, the vault file rows and
 * the comments send button all render through this component too (they used
 * to draw their own squares, so the setting never reached them). The glyph
 * is also CAPPED at ~60% of the side (iconChipGlyphCap) so the large icon
 * scale can never crowd the fixed chip box.
 */
export function IconChip({
  name,
  size = 23,
  side = 44,
  tint,
  iconColor,
  flipX,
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
  /** Mirrors the glyph horizontally under RTL (directional glyphs). */
  flipX?: boolean;
  style?: StyleProp<ViewStyle>;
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
      <Icon
        name={name}
        size={size}
        color={iconColor ?? tint}
        maxSize={iconChipGlyphCap(side)}
        flipX={flipX}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

import { useMemo } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import glyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json';
import type { ComponentProps } from 'react';
import { colors } from './theme';
import { mapIconName, scaleIconSize, type IconStyleId } from '@/domain/iconStyle';
import { useSettingsStore } from '@/state/settingsStore';

export type IconName = ComponentProps<typeof Ionicons>['name'];

type IconProps = {
  name: IconName;
  /** Accepts any color shape (tab bar passes its internal ColorValue). */
  color?: unknown;
  size?: number;
};

/**
 * The app-wide icon renderer. v6.4 — every glyph now flows through the
 * iconStyle setting (domain/iconStyle): default keeps the designed mix of
 * filled/outline accents, while outline/filled/sharp impose ONE shape on
 * the whole app, this component's callers included (tab bar, sheets, grids).
 *
 * The remapped name is checked against the bundled Ionicons glyph map — the
 * ~6% of names without a variant render with their ORIGINAL name instead of
 * a missing-glyph box.
 *
 * v6.5 — the iconSizeScale setting multiplies the caller's size here, so all
 * ~150 call sites scale together («حجم الأيقونات»: صغير/عادي/كبير).
 */
export function Icon({ name, color, size = 30 }: IconProps) {
  const iconStyle = useSettingsStore((s) => s.iconStyle);
  const iconSizeScale = useSettingsStore((s) => s.iconSizeScale);
  const mapped = useMemo(
    () => resolveIconName(name, iconStyle),
    [name, iconStyle],
  );
  const scaledSize = useMemo(
    () => scaleIconSize(size, iconSizeScale),
    [size, iconSizeScale],
  );
  return (
    <Ionicons
      name={mapped}
      color={(color ?? colors.text) as string}
      size={scaledSize}
    />
  );
}

/** mapIconName + the glyph-map existence guard (missing → original name). */
export function resolveIconName(name: string, style: IconStyleId): IconName {
  const mapped = mapIconName(name, style);
  if (mapped === name) {
    return name as IconName;
  }
  return (mapped in glyphMap ? mapped : name) as IconName;
}

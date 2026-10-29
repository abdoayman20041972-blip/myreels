import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { colors } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

type IconProps = {
  name: IconName;
  /** Accepts any color shape (tab bar passes its internal ColorValue). */
  color?: unknown;
  size?: number;
};

export function Icon({ name, color, size = 30 }: IconProps) {
  return <Ionicons name={name} color={(color ?? colors.text) as string} size={size} />;
}

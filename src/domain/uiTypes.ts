import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

/**
 * Shared leaf types that BOTH the domain and the ui/state layers use. Kept
 * in domain (type-only) so domain files never import state or ui:
 * ui -> domain and state -> domain are the allowed directions.
 */

/** A glyph name from the Ionicons set (the only icon font the app uses). */
export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Which fake app the disguise shows. */
export type FacadeKind = 'calculator' | 'notes' | 'weather';

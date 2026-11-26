import type { FacadeKind } from '../state/facadeStore';

/** Maps the launcher icon to its fake app (null = the real app). */
export function facadeKindForIcon(icon: string | null | undefined): FacadeKind | null {
  return icon === 'calculator' || icon === 'notes' || icon === 'weather' ? icon : null;
}

/**
 * Whether the fake app must cover the real one. Needs ALL of: the setting is
 * on, the icon is disguised, and a lock is configured (the secret has to
 * exist, or nobody could ever get in).
 */
export function shouldEngageFacade(input: {
  enabled: boolean;
  icon: string | null | undefined;
  lockEnabled: boolean;
  lockMethod: string | null;
}): FacadeKind | null {
  if (!input.enabled || !input.lockEnabled || input.lockMethod == null) {
    return null;
  }
  return facadeKindForIcon(input.icon);
}

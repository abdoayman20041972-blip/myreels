import { Linking } from 'react-native';
import * as MediaLibrary from 'expo-media-library/legacy';
import { settingsStore } from '../state/settingsStore';

/**
 * Video-only permissions (plan 5.1). Read-only: the app never writes media.
 */
export type VideoPermissionState = {
  granted: boolean;
  limited: boolean;
  canAskAgain: boolean;
};

function toState(resp: MediaLibrary.PermissionResponse): VideoPermissionState {
  const access = resp.accessPrivileges ?? undefined;
  const granted = resp.granted === true && access !== 'none';
  return {
    granted,
    limited: access === 'limited',
    canAskAgain: resp.canAskAgain !== false,
  };
}

export async function readVideoPermission(): Promise<VideoPermissionState> {
  const resp = await MediaLibrary.getPermissionsAsync(false, ['video']);
  const state = toState(resp);
  settingsStore.getState().setPermission(state);
  return state;
}

export async function requestVideoPermission(): Promise<VideoPermissionState> {
  const resp = await MediaLibrary.requestPermissionsAsync(false, ['video']);
  const state = toState(resp);
  settingsStore.getState().setPermission(state);
  return state;
}

/** Fast boolean check used by the sync service. */
export async function hasVideoPermission(): Promise<boolean> {
  const resp = await MediaLibrary.getPermissionsAsync(false, ['video']);
  return resp.granted === true && (resp.accessPrivileges ?? 'all') !== 'none';
}

/** Android 14 limited access: expand the user's selection (plan 5.1). */
export async function presentPermissionsPicker(): Promise<boolean> {
  if (typeof MediaLibrary.presentPermissionsPickerAsync !== 'function') {
    return false;
  }
  try {
    await MediaLibrary.presentPermissionsPickerAsync();
    return true;
  } catch {
    return false;
  }
}

export function openSystemSettings(): void {
  Linking.openSettings().catch(() => {});
}

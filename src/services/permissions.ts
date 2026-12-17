import { Linking } from 'react-native';
import * as MediaLibrary from 'expo-media-library/legacy';
import { settingsStore } from '../state/settingsStore';
import { storageAccessNative } from '../../modules/my-storage-access';

/**
 * Video-only permissions (plan 5.1). Read-only: the app never writes media.
 */
type VideoPermissionState = {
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

/* ------------------------------------------------------------------ */
/* 8.3.0 — «All files access» (MANAGE_EXTERNAL_STORAGE)                 */
/* ------------------------------------------------------------------ */

/**
 * Is «All files access» granted right now?
 *
 * False on every build without the native module (Jest, Expo Go, an APK made
 * before 8.3.0) and on Android below 11, where the grant does not exist. Every
 * caller treats false as «stay in app-private storage»: nothing ever reads or
 * writes the shared volume on a guess.
 */
export function hasAllFilesAccess(): boolean {
  try {
    return storageAccessNative()?.hasAllFilesAccess() === true;
  } catch {
    return false;
  }
}

/**
 * Opens the system screen where the grant is given. There is no runtime dialog
 * for this permission, so the ONLY way in is Settings > Special app access >
 * All files access (where the app appears as «Weather»).
 *
 * Called from an explicit button tap only — never from boot or from a
 * background pass, which would yank the user out of whatever they were doing.
 */
export async function requestAllFilesAccess(): Promise<boolean> {
  try {
    return storageAccessNative()?.openAllFilesAccessSettings() === true;
  } catch {
    return false;
  }
}

/** `/storage/emulated/0`, or null when the native module cannot answer. */
export function externalStorageRoot(): string | null {
  try {
    const root = storageAccessNative()?.getExternalStorageRoot();
    return typeof root === 'string' && root.length > 0 ? root : null;
  } catch {
    return null;
  }
}

/** Free bytes on the volume holding `path`; NaN when it cannot be measured. */
export function freeBytesAtPath(path: string): number {
  try {
    const bytes = storageAccessNative()?.getFreeBytesAtPath(path);
    return typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : Number.NaN;
  } catch {
    return Number.NaN;
  }
}

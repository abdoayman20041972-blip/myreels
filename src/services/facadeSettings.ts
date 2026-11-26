import { openDatabase } from '../data/db';
import { getSetting, setSetting, SETTINGS_KEYS } from '../data/settingsRepo';
import { useFacadeStore } from '../state/facadeStore';

export async function loadFacadeEnabled(): Promise<boolean> {
  try {
    const db = await openDatabase();
    const on = (await getSetting(db, SETTINGS_KEYS.facadeEnabled)) === '1';
    useFacadeStore.getState().setEnabled(on);
    return on;
  } catch {
    return false;
  }
}

export async function saveFacadeEnabled(on: boolean): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, SETTINGS_KEYS.facadeEnabled, on ? '1' : '0');
  useFacadeStore.getState().setEnabled(on);
}

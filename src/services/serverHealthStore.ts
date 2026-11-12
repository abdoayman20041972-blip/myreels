import { openDatabase } from '../data/db';
import { getSetting, setSetting, SETTINGS_KEYS } from '../data/settingsRepo';
import { healthToJson, parseHealthJson, type ServerHealthMap } from '../domain/serverHealth';

/**
 * v5.5 — persistence for the cross-download server health map. Best effort
 * by design: a broken store means "no cooldowns", never a blocked download
 * (every failure path degrades to an empty map / a skipped save).
 */

/** Reads the persisted health map; {} when anything goes wrong. */
export async function loadServerHealth(): Promise<ServerHealthMap> {
  try {
    const db = await openDatabase();
    return parseHealthJson(await getSetting(db, SETTINGS_KEYS.cobaltServerHealth));
  } catch {
    return {};
  }
}

/** Persists the updated health map; failures are swallowed. */
export async function saveServerHealth(health: ServerHealthMap, now: number): Promise<void> {
  try {
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.cobaltServerHealth, healthToJson(health, now));
  } catch {
    /* best effort — the cooldown is an optimization, not a guarantee */
  }
}

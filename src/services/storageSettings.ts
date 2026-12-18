import { openDatabase } from '../data/db';
import { getSetting, setSetting, SETTINGS_KEYS } from '../data/settingsRepo';
import {
  PLAYBACK_CACHE_DEFAULTS,
  normalizePlaybackCacheConfig,
  type PlaybackCacheConfig,
} from '../domain/playbackCache';
import type { MigrationMode } from '../domain/storageRoot';

/**
 * 8.3.0 — typed access to the storage/migration and playback-cache settings.
 *
 * Every reader is defensive: a dead database or a hand-edited row must never
 * crash a screen, and must never be read as "migration is running" (which would
 * suspend the sweepers forever) or as "external is the target" (which would
 * point the app at a folder it cannot reach).
 */

export type StorageTargetMode = 'internal' | 'external';

export type MigrationStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed_copy_all'
  | 'done';

export type MigrationState = {
  status: MigrationStatus;
  mode: MigrationMode;
  lastVideoId: string | null;
  movedCount: number;
  movedBytes: number;
  failedIds: string[];
  updatedAt: number;
};

export type LedgerEntry = {
  videoId: string;
  oldInternalUri: string;
  externalUri: string;
  bytes: number;
};

export const IDLE_MIGRATION_STATE: MigrationState = {
  status: 'idle',
  mode: 'copy-all',
  lastVideoId: null,
  movedCount: 0,
  movedBytes: 0,
  failedIds: [],
  updatedAt: 0,
};

function isStatus(value: unknown): value is MigrationStatus {
  return (
    value === 'idle' ||
    value === 'running' ||
    value === 'paused' ||
    value === 'completed_copy_all' ||
    value === 'done'
  );
}

export function parseMigrationState(raw: string | null | undefined): MigrationState {
  if (!raw) {
    return { ...IDLE_MIGRATION_STATE };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MigrationState>;
    return {
      status: isStatus(parsed.status) ? parsed.status : 'idle',
      mode: parsed.mode === 'per-file' ? 'per-file' : 'copy-all',
      lastVideoId: typeof parsed.lastVideoId === 'string' ? parsed.lastVideoId : null,
      movedCount: Number.isFinite(parsed.movedCount) ? Number(parsed.movedCount) : 0,
      movedBytes: Number.isFinite(parsed.movedBytes) ? Number(parsed.movedBytes) : 0,
      failedIds: Array.isArray(parsed.failedIds)
        ? parsed.failedIds.filter((id): id is string => typeof id === 'string')
        : [],
      updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : 0,
    };
  } catch {
    return { ...IDLE_MIGRATION_STATE };
  }
}

export async function getMigrationState(): Promise<MigrationState> {
  try {
    const db = await openDatabase();
    return parseMigrationState(await getSetting(db, SETTINGS_KEYS.storageMigrationState));
  } catch {
    return { ...IDLE_MIGRATION_STATE };
  }
}

export async function setMigrationState(state: MigrationState): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, SETTINGS_KEYS.storageMigrationState, JSON.stringify(state));
}

/** True while the migration owns the media folders (sweepers must stand down). */
export async function isMigrationActive(): Promise<boolean> {
  const state = await getMigrationState();
  return state.status === 'running' || state.status === 'completed_copy_all';
}

export async function getStorageTargetMode(): Promise<StorageTargetMode> {
  try {
    const db = await openDatabase();
    const raw = await getSetting(db, SETTINGS_KEYS.storageTargetMode);
    return raw === 'external' ? 'external' : 'internal';
  } catch {
    return 'internal';
  }
}

export async function setStorageTargetMode(mode: StorageTargetMode): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, SETTINGS_KEYS.storageTargetMode, mode === 'external' ? 'external' : 'internal');
}

export async function getExternalRootUri(): Promise<string | null> {
  try {
    const db = await openDatabase();
    const raw = await getSetting(db, SETTINGS_KEYS.externalStorageRootUri);
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export async function setExternalRootUri(uri: string | null): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, SETTINGS_KEYS.externalStorageRootUri, uri ?? '');
}

/**
 * What the migration ledger actually is, without ever answering «zero» for a
 * read that failed.
 *
 * 8.3.3 and earlier answered `[]` for a missing key, a corrupt value AND a
 * database error alike, so the cleanup entry in the storage screen could not
 * tell «nothing was ever recorded» from «the record exists but I cannot read
 * it». The delete path keeps using `getMigrationLedger` (an unreadable ledger
 * deletes nothing); the screen uses this.
 */
export type MigrationLedgerRead =
  | { status: 'ok'; entries: LedgerEntry[]; dropped: number }
  | { status: 'empty' }
  | { status: 'unreadable'; reason: 'corrupt' | 'shape' | 'db' };

function isLedgerEntry(value: unknown): value is LedgerEntry {
  const entry = value as Partial<LedgerEntry> | null;
  return (
    typeof entry?.videoId === 'string' &&
    entry.videoId.length > 0 &&
    typeof entry.oldInternalUri === 'string' &&
    entry.oldInternalUri.length > 0 &&
    typeof entry.externalUri === 'string' &&
    entry.externalUri.length > 0 &&
    // A negative or fractional size is not a size: it is a broken row, and it
    // must count as dropped rather than be shown as a silent zero.
    typeof entry.bytes === 'number' &&
    Number.isInteger(entry.bytes) &&
    entry.bytes >= 0
  );
}

export async function readMigrationLedger(): Promise<MigrationLedgerRead> {
  let raw: string | null;
  try {
    const db = await openDatabase();
    raw = await getSetting(db, SETTINGS_KEYS.storageMigrationLedger);
  } catch {
    return { status: 'unreadable', reason: 'db' };
  }
  if (raw == null) {
    // A missing key is the only genuine «nothing was ever written».
    return { status: 'empty' };
  }
  if (raw === '') {
    // The app always writes JSON, so an empty value is a broken record, not a
    // proven empty one.
    return { status: 'unreadable', reason: 'corrupt' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { status: 'unreadable', reason: 'corrupt' };
  }
  if (!Array.isArray(parsed)) {
    return { status: 'unreadable', reason: 'shape' };
  }
  if (parsed.length === 0) {
    // `[]` is what a finished cleanup writes (`saveLedger([])`): a real,
    // proven «no internal originals left in the record», not a broken read.
    return { status: 'empty' };
  }
  const entries = parsed.filter(isLedgerEntry);
  const dropped = parsed.length - entries.length;
  if (entries.length === 0) {
    // A non-empty value that carries no usable entry is a broken record, not
    // «nothing to clean»: say so instead of showing a clean zero.
    return { status: 'unreadable', reason: 'shape' };
  }
  return { status: 'ok', entries, dropped };
}

/**
 * The migration state, read the same honest way as the ledger: a missing value
 * is «empty», a corrupt value or a dead database is «unreadable». The cleanup
 * entry needs that difference — `getMigrationState` answers IDLE_MIGRATION_STATE
 * for both, which reads as «nothing ever happened here».
 */
export type MigrationStateRead =
  | { status: 'ok'; state: MigrationState }
  | { status: 'empty' }
  | { status: 'unreadable'; reason: 'corrupt' | 'db' };

export async function readMigrationState(): Promise<MigrationStateRead> {
  let raw: string | null;
  try {
    const db = await openDatabase();
    raw = await getSetting(db, SETTINGS_KEYS.storageMigrationState);
  } catch {
    return { status: 'unreadable', reason: 'db' };
  }
  if (raw == null) {
    return { status: 'empty' };
  }
  if (raw === '') {
    return { status: 'unreadable', reason: 'corrupt' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { status: 'unreadable', reason: 'corrupt' };
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 'unreadable', reason: 'corrupt' };
  }
  const value = parsed as Partial<MigrationState>;
  // The three fields the entry reasons about must be real; anything else may
  // be filled in by the tolerant parser below.
  if (
    !isStatus(value.status) ||
    (value.mode !== 'copy-all' && value.mode !== 'per-file') ||
    // A negative or fractional counter is a broken state, not a zero: it must
    // not slide through as «nothing moved».
    typeof value.movedCount !== 'number' ||
    !Number.isInteger(value.movedCount) ||
    value.movedCount < 0 ||
    typeof value.updatedAt !== 'number' ||
    !Number.isInteger(value.updatedAt) ||
    value.updatedAt < 0
  ) {
    return { status: 'unreadable', reason: 'corrupt' };
  }
  return { status: 'ok', state: parseMigrationState(raw) };
}

export async function getMigrationLedger(): Promise<LedgerEntry[]> {
  try {
    const db = await openDatabase();
    const raw = await getSetting(db, SETTINGS_KEYS.storageMigrationLedger);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((e): e is LedgerEntry => {
      const entry = e as Partial<LedgerEntry>;
      return (
        typeof entry?.videoId === 'string' &&
        typeof entry?.oldInternalUri === 'string' &&
        typeof entry?.externalUri === 'string'
      );
    });
  } catch {
    return [];
  }
}

/**
 * 8.3.4 — what the cleanup did, kept on the device so the screen can show it
 * after the fact: when, how many internal copies went, how much was freed, and
 * which rows were left alone with the reason.
 */
export type CleanupLogEntry = {
  at: number;
  deleted: number;
  bytes: number;
  remaining: number;
  skipped: { videoId: string; reason: string }[];
};

/** How many runs the screen keeps. Older runs fall off the end. */
export const CLEANUP_LOG_MAX = 10;

function isCleanupLogEntry(value: unknown): value is CleanupLogEntry {
  const entry = value as Partial<CleanupLogEntry> | null;
  return (
    typeof entry?.at === 'number' &&
    Number.isFinite(entry.at) &&
    typeof entry.deleted === 'number' &&
    typeof entry.bytes === 'number' &&
    typeof entry.remaining === 'number' &&
    Array.isArray(entry.skipped)
  );
}

export async function readCleanupLog(): Promise<CleanupLogEntry[]> {
  try {
    const db = await openDatabase();
    const raw = await getSetting(db, SETTINGS_KEYS.storageCleanupLog);
    if (raw == null || raw === '') {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(isCleanupLogEntry)
      .slice(0, CLEANUP_LOG_MAX)
      .map((entry) => ({
        ...entry,
        skipped: entry.skipped.filter(
          (item) => item != null && typeof item.videoId === 'string' && typeof item.reason === 'string',
        ),
      }));
  } catch {
    return [];
  }
}

export async function appendCleanupLog(entry: CleanupLogEntry): Promise<void> {
  const existing = await readCleanupLog();
  const next = [entry, ...existing].slice(0, CLEANUP_LOG_MAX);
  const db = await openDatabase();
  await setSetting(db, SETTINGS_KEYS.storageCleanupLog, JSON.stringify(next));
}

export async function setMigrationLedger(entries: LedgerEntry[]): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, SETTINGS_KEYS.storageMigrationLedger, JSON.stringify(entries));
}

/** The live playback-cache policy (defaults 1/1, warm 0, auto-clear ON). */
export async function getPlaybackCacheConfig(): Promise<PlaybackCacheConfig> {
  try {
    const db = await openDatabase();
    const [before, after, warm, autoClear] = await Promise.all([
      getSetting(db, SETTINGS_KEYS.playbackWindowBefore),
      getSetting(db, SETTINGS_KEYS.playbackWindowAfter),
      getSetting(db, SETTINGS_KEYS.playbackWarmMax),
      getSetting(db, SETTINGS_KEYS.autoClearPlayCacheOnExit),
    ]);
    return normalizePlaybackCacheConfig({
      before: before == null ? PLAYBACK_CACHE_DEFAULTS.before : Number(before),
      after: after == null ? PLAYBACK_CACHE_DEFAULTS.after : Number(after),
      warmMax: warm == null ? PLAYBACK_CACHE_DEFAULTS.warmMax : Number(warm),
      autoClearOnExit:
        autoClear == null ? PLAYBACK_CACHE_DEFAULTS.autoClearOnExit : autoClear === '1',
    });
  } catch {
    return { ...PLAYBACK_CACHE_DEFAULTS };
  }
}

/** Writes the given knobs (others untouched) and returns the whole config. */
export async function setPlaybackCacheConfig(
  patch: Partial<PlaybackCacheConfig>,
): Promise<PlaybackCacheConfig> {
  const next = normalizePlaybackCacheConfig({ ...(await getPlaybackCacheConfig()), ...patch });
  const db = await openDatabase();
  await setSetting(db, SETTINGS_KEYS.playbackWindowBefore, String(next.before));
  await setSetting(db, SETTINGS_KEYS.playbackWindowAfter, String(next.after));
  await setSetting(db, SETTINGS_KEYS.playbackWarmMax, String(next.warmMax));
  await setSetting(db, SETTINGS_KEYS.autoClearPlayCacheOnExit, next.autoClearOnExit ? '1' : '0');
  return next;
}

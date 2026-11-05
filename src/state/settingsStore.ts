import { create } from 'zustand';
import { openDatabase } from '../data/db';
import {
  SETTINGS_KEYS,
  deleteSetting,
  getSetting,
  setSetting,
} from '../data/settingsRepo';
import {
  DEFAULT_SPEED_OPTIONS,
  isDefaultSpeedOption,
  type DefaultSpeed,
} from '../domain/playbackRate';
import { ACCENT_PRESETS } from '../ui/theme';
import { hashPassword, verifyPassword } from '../services/hiddenFolder';
import { nextPwLockoutState, type PwLockoutState } from '../domain/vaultCrypto';
import { normalizeCobaltServerUrl } from '../domain/cobalt';
import {
  COBALT_SERVERS_LIMIT,
  legacyToServers,
  parseServersJson,
  serversToJson,
  type CobaltServer,
} from '../domain/cobaltServers';

/**
 * Global settings (Phase 2): haptics, default speed and hide-watched are
 * persisted in the DB; the permission snapshot is memory-only.
 *
 * v2.1 adds: appearance (accent + feed overlays), progress thickness, app
 * lock + timeout, and the hidden-folder password (salt + hash).
 *
 * v3.1: `muted` is a SESSION-ONLY value — every process starts muted, the
 * volume keys / the speaker button release it once, and nothing but a full
 * app kill brings the silence back. It is never read from or written to the
 * DB (the old `muted` / `mute_on_launch` rows are simply ignored).
 */
type PermissionSnapshot = {
  granted: boolean;
  limited: boolean;
  canAskAgain: boolean;
  checkedAt: number;
};

const DEFAULT_ACCENT = ACCENT_PRESETS[0];

/** The only thicknesses the progress bar may take (dp). */
const PROGRESS_THICKNESSES = [2, 3, 4] as const;
type ProgressThickness = (typeof PROGRESS_THICKNESSES)[number];

/** Lock timeout choices (seconds); 0 = lock immediately. */
const LOCK_TIMEOUTS = [0, 30, 60, 300] as const;
type LockTimeout = (typeof LOCK_TIMEOUTS)[number];

function isAccentPreset(v: string): boolean {
  return (ACCENT_PRESETS as readonly string[]).includes(v);
}

function parseThickness(raw: string | null): ProgressThickness {
  const n = Number(raw);
  return (PROGRESS_THICKNESSES as readonly number[]).includes(n) ? (n as ProgressThickness) : 3;
}

function parseLockTimeout(raw: string | null): LockTimeout {
  const n = Number(raw);
  return (LOCK_TIMEOUTS as readonly number[]).includes(n) ? (n as LockTimeout) : 0;
}

type SettingsState = {
  hydrated: boolean;
  /** v3.1 — SESSION-ONLY: starts muted on every cold start; volume keys or
   *  the speaker toggle release it; never persisted, never reset on resume. */
  muted: boolean;
  /** Haptic feedback on like/share/sheet picks (Phase 2). */
  hapticsEnabled: boolean;
  /** Global default playback speed; videos without an explicit per-video
   *  choice (playback_rate_custom = 0) play at this rate. */
  defaultSpeed: DefaultSpeed;
  /** General feed shows only unseen videos (Phase 2). */
  hideWatched: boolean;
  permission: PermissionSnapshot | null;

  // v2.1 — appearance
  accentColor: string;
  showActionLabels: boolean;
  showFolderChip: boolean;
  showFilename: boolean;
  progressThickness: ProgressThickness;

  // v2.1 — privacy & security
  appLockEnabled: boolean;
  lockTimeoutSec: LockTimeout;
  hiddenFolderVisible: boolean;
  hiddenPwSalt: string | null;
  hiddenPwHash: string | null;
  /** v2.2: try fingerprint FIRST when opening the hidden folder
   *  (password prompt stays as the fallback). */
  hiddenBiometricUnlock: boolean;

  // v2.2 — daily deletion
  /** When ON: at the first app open of each day, fully-watched videos are
   *  deleted from the DEVICE gallery (library rows survive as missing). */
  dailyDeleteEnabled: boolean;

  // v3.2 — edge gestures (brightness / volume)
  /** When ON: a vertical drag on the LEFT screen edge adjusts the app-window
   *  brightness, on the RIGHT edge the media volume. Default ON. */
  edgeGesturesEnabled: boolean;

  /** v4.2 — super security: FLAG_SECURE blocks screenshots/recording of the
   * app (default ON). Persisted. */
  blockScreenshots: boolean;

  /** v4.2 — session-only hidden-password lockout (super security): wrong
   * attempts + the cooldown deadline. Never persisted. */
  hiddenPwFails: number;
  hiddenPwLockUntil: number;

  // v5.0 — download servers (ordered failover chain)
  /** The user's cobalt servers, tried in order until one resolves the link.
   * An empty list disables the server layer entirely. */
  cobaltServers: CobaltServer[];

  /** v5.1 — shares from other apps start downloading immediately, without
   * waiting for the share page's download button. Persisted, default OFF. */
  autoDownloadOnShare: boolean;

  /** v5.1.1 — local notifications for downloads that finish or fail while
   * the user is inside ANOTHER app (e.g. a heads-up «فشل التنزيل» banner
   * over Instagram). Persisted, default ON. */
  downloadNotificationsEnabled: boolean;

  hydrate: () => Promise<void>;
  /** v3.1 — flips the SESSION mute state. Not persisted: a full app kill is
   *  the only thing that returns the app to its muted cold start. */
  setMuted: (muted: boolean) => void;
  setHapticsEnabled: (enabled: boolean) => Promise<void>;
  setDefaultSpeed: (rate: DefaultSpeed) => Promise<void>;
  setHideWatched: (hide: boolean) => Promise<void>;
  setPermission: (p: Omit<PermissionSnapshot, 'checkedAt'> | null) => void;

  setAccentColor: (hex: string) => Promise<void>;
  setShowActionLabels: (on: boolean) => Promise<void>;
  setShowFolderChip: (on: boolean) => Promise<void>;
  setShowFilename: (on: boolean) => Promise<void>;
  setProgressThickness: (t: ProgressThickness) => Promise<void>;

  setAppLockEnabled: (on: boolean) => Promise<void>;
  setLockTimeoutSec: (sec: LockTimeout) => Promise<void>;
  setHiddenFolderVisible: (visible: boolean) => Promise<void>;
  setHiddenBiometricUnlock: (on: boolean) => Promise<void>;
  setDailyDeleteEnabled: (on: boolean) => Promise<void>;
  setEdgeGesturesEnabled: (on: boolean) => Promise<void>;

  /** Adds a normalized, non-duplicate server to the end of the chain.
   * Returns false (and persists nothing) for an invalid URL, a duplicate
   * or a full list. */
  addCobaltServer: (url: string, apiKey?: string) => Promise<boolean>;
  /** Removes the server with this exact (normalized) URL. */
  removeCobaltServer: (url: string) => Promise<void>;
  /** v5.3 — moves a server up (−1) or down (+1) the chain. The persisted
   * order IS the failover order: server 1 is tried first; when it fails
   * (or falls mid-transfer) the next one takes over automatically. */
  moveCobaltServer: (url: string, delta: number) => Promise<void>;

  setAutoDownloadOnShare: (on: boolean) => Promise<void>;
  setDownloadNotificationsEnabled: (on: boolean) => Promise<void>;

  setHiddenPassword: (pw: string) => Promise<void>;
  clearHiddenPassword: () => Promise<void>;
  verifyHiddenPassword: (pw: string) => Promise<boolean>;
  setBlockScreenshots: (on: boolean) => Promise<void>;
  /** v4.2 — records a WRONG hidden-password attempt; returns the new lockout
   * state (engages the 30s cooldown at the 5th consecutive miss). */
  registerHiddenPwFailure: () => PwLockoutState;
  /** v4.2 — clears the lockout counters after a success. */
  resetHiddenPwFailures: () => void;
};

/** Parses a stored speed; falls back to 1x unless it is a selectable value. */
function parseSpeed(raw: string | null): DefaultSpeed {
  const parsed = Number(raw);
  return raw != null && isDefaultSpeedOption(parsed) ? parsed : 1;
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  hydrated: false,
  // v3.1 — session mute: every cold start is silent until the user raises
  // or lowers the hardware volume (or taps the speaker button).
  muted: true,
  hapticsEnabled: true, // default: haptics ON
  defaultSpeed: 1,
  hideWatched: false,
  permission: null,

  accentColor: DEFAULT_ACCENT,
  showActionLabels: true,
  showFolderChip: true,
  showFilename: true,
  progressThickness: 3,

  appLockEnabled: false,
  lockTimeoutSec: 0,
  hiddenFolderVisible: true,
  hiddenPwSalt: null,
  hiddenPwHash: null,
  hiddenBiometricUnlock: true,

  dailyDeleteEnabled: false,

  edgeGesturesEnabled: true,

  blockScreenshots: true, // v4.2 — super security default: ON
  hiddenPwFails: 0,
  hiddenPwLockUntil: 0,

  cobaltServers: [],

  autoDownloadOnShare: false, // v5.1 — default OFF

  downloadNotificationsEnabled: true, // v5.1.1 — default ON

  hydrate: async () => {
    const db = await openDatabase();
    // Deterministic order — tests rely on it:
    // haptics, speed, hideWatched, appLockEnabled, lockTimeoutSec,
    // hiddenFolderVisible, hiddenPwSalt, hiddenPwHash, accentColor,
    // showActionLabels, showFolderChip, showFilename, progressThickness,
    // hiddenBiometricUnlock, dailyDeleteEnabled, cobaltServers (+ the
    // legacy single-server keys for migration).
    // (v3.1: `muted` / `mute_on_launch` are deliberately NOT read — the mute
    // state is a session value that always starts silent on a cold start.)
    const [
      hapticsRaw,
      speedRaw,
      hideRaw,
      appLockRaw,
      lockTimeoutRaw,
      hiddenVisibleRaw,
      pwSaltRaw,
      pwHashRaw,
      accentRaw,
      actionLabelsRaw,
      folderChipRaw,
      filenameRaw,
      thicknessRaw,
      hiddenBiometricRaw,
      dailyDeleteRaw,
      edgeGesturesRaw,
      blockScreenshotsRaw,
      cobaltServersRaw,
      legacyServerRaw,
      legacyKeyRaw,
      autoShareRaw,
      downloadNotifRaw,
    ] = await Promise.all([
      getSetting(db, SETTINGS_KEYS.hapticsEnabled),
      getSetting(db, SETTINGS_KEYS.defaultSpeed),
      getSetting(db, SETTINGS_KEYS.hideWatched),
      getSetting(db, SETTINGS_KEYS.appLockEnabled),
      getSetting(db, SETTINGS_KEYS.lockTimeoutSec),
      getSetting(db, SETTINGS_KEYS.hiddenFolderVisible),
      getSetting(db, SETTINGS_KEYS.hiddenPwSalt),
      getSetting(db, SETTINGS_KEYS.hiddenPwHash),
      getSetting(db, SETTINGS_KEYS.accentColor),
      getSetting(db, SETTINGS_KEYS.showActionLabels),
      getSetting(db, SETTINGS_KEYS.showFolderChip),
      getSetting(db, SETTINGS_KEYS.showFilename),
      getSetting(db, SETTINGS_KEYS.progressThickness),
      getSetting(db, SETTINGS_KEYS.hiddenBiometricUnlock),
      getSetting(db, SETTINGS_KEYS.dailyDeleteEnabled),
      getSetting(db, SETTINGS_KEYS.edgeGesturesEnabled),
      getSetting(db, SETTINGS_KEYS.blockScreenshots),
      getSetting(db, SETTINGS_KEYS.cobaltServers),
      getSetting(db, SETTINGS_KEYS.cobaltServerUrl),
      getSetting(db, SETTINGS_KEYS.cobaltApiKey),
      getSetting(db, SETTINGS_KEYS.autoDownloadOnShare),
      getSetting(db, SETTINGS_KEYS.downloadNotificationsEnabled),
    ]);
    set({
      hydrated: true,
      hapticsEnabled: hapticsRaw !== '0',
      defaultSpeed: parseSpeed(speedRaw),
      hideWatched: hideRaw === '1',
      appLockEnabled: appLockRaw === '1',
      lockTimeoutSec: parseLockTimeout(lockTimeoutRaw),
      hiddenFolderVisible: hiddenVisibleRaw !== '0', // default ON when key missing
      hiddenPwSalt: pwSaltRaw || null,
      hiddenPwHash: pwHashRaw || null,
      accentColor: accentRaw != null && isAccentPreset(accentRaw) ? accentRaw : DEFAULT_ACCENT,
      showActionLabels: actionLabelsRaw !== '0', // default ON when key missing
      showFolderChip: folderChipRaw !== '0',
      showFilename: filenameRaw !== '0',
      progressThickness: parseThickness(thicknessRaw),
      hiddenBiometricUnlock: hiddenBiometricRaw !== '0', // default ON when key missing
      dailyDeleteEnabled: dailyDeleteRaw === '1', // default OFF — destructive
      edgeGesturesEnabled: edgeGesturesRaw !== '0', // default ON
      blockScreenshots: blockScreenshotsRaw !== '0', // v4.2 — default ON
      // v5.0 — the server list; a pre-v5 single server migrates in.
      cobaltServers: await migrateCobaltServers(db, cobaltServersRaw, legacyServerRaw, legacyKeyRaw),
      autoDownloadOnShare: autoShareRaw === '1', // v5.1 — default OFF
      downloadNotificationsEnabled: downloadNotifRaw !== '0', // v5.1.1 — default ON
    });
  },

  setMuted: (muted) => {
    // v3.1 — session-only: no DB write. Survives navigation and backgrounding
    // by design; a full process kill is the only reset.
    set({ muted });
  },

  setHapticsEnabled: async (enabled) => {
    set({ hapticsEnabled: enabled });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.hapticsEnabled, enabled ? '1' : '0');
  },

  setDefaultSpeed: async (rate) => {
    if (!isDefaultSpeedOption(rate)) {
      return;
    }
    set({ defaultSpeed: rate });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.defaultSpeed, String(rate));
  },

  setHideWatched: async (hide) => {
    set({ hideWatched: hide });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.hideWatched, hide ? '1' : '0');
  },

  setPermission: (p) => {
    if (!p) {
      set({ permission: null });
      return;
    }
    set({ permission: { ...p, checkedAt: Date.now() } });
  },

  setAccentColor: async (hex) => {
    if (!isAccentPreset(hex)) {
      return; // only preset values are accepted
    }
    set({ accentColor: hex });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.accentColor, hex);
  },

  setShowActionLabels: async (on) => {
    set({ showActionLabels: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.showActionLabels, on ? '1' : '0');
  },

  setShowFolderChip: async (on) => {
    set({ showFolderChip: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.showFolderChip, on ? '1' : '0');
  },

  setShowFilename: async (on) => {
    set({ showFilename: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.showFilename, on ? '1' : '0');
  },

  setProgressThickness: async (t) => {
    if (!(PROGRESS_THICKNESSES as readonly number[]).includes(t)) {
      return;
    }
    set({ progressThickness: t });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.progressThickness, String(t));
  },

  setAppLockEnabled: async (on) => {
    set({ appLockEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.appLockEnabled, on ? '1' : '0');
  },

  setLockTimeoutSec: async (sec) => {
    if (!(LOCK_TIMEOUTS as readonly number[]).includes(sec)) {
      return;
    }
    set({ lockTimeoutSec: sec });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.lockTimeoutSec, String(sec));
  },

  setHiddenFolderVisible: async (visible) => {
    set({ hiddenFolderVisible: visible });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.hiddenFolderVisible, visible ? '1' : '0');
  },

  setHiddenBiometricUnlock: async (on) => {
    set({ hiddenBiometricUnlock: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.hiddenBiometricUnlock, on ? '1' : '0');
  },

  setDailyDeleteEnabled: async (on) => {
    set({ dailyDeleteEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.dailyDeleteEnabled, on ? '1' : '0');
  },

  setEdgeGesturesEnabled: async (on) => {
    set({ edgeGesturesEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.edgeGesturesEnabled, on ? '1' : '0');
  },

  addCobaltServer: async (url, apiKey) => {
    const normalized = normalizeCobaltServerUrl(url);
    if (!normalized) {
      return false;
    }
    const list = get().cobaltServers;
    if (list.some((s) => s.url === normalized) || list.length >= COBALT_SERVERS_LIMIT) {
      return false;
    }
    const key = apiKey?.trim();
    const next = [...list, key ? { url: normalized, apiKey: key } : { url: normalized }];
    set({ cobaltServers: next });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.cobaltServers, serversToJson(next));
    return true;
  },

  removeCobaltServer: async (url) => {
    const next = get().cobaltServers.filter((s) => s.url !== url);
    if (next.length === get().cobaltServers.length) {
      return;
    }
    set({ cobaltServers: next });
    const db = await openDatabase();
    if (next.length > 0) {
      await setSetting(db, SETTINGS_KEYS.cobaltServers, serversToJson(next));
    } else {
      await deleteSetting(db, SETTINGS_KEYS.cobaltServers);
    }
  },

  moveCobaltServer: async (url, delta) => {
    if (delta !== -1 && delta !== 1) {
      return; // only single-step moves from the UI
    }
    const list = [...get().cobaltServers];
    const from = list.findIndex((s) => s.url === url);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= list.length) {
      return; // not found, or already at that edge
    }
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    set({ cobaltServers: list });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.cobaltServers, serversToJson(list));
  },

  setAutoDownloadOnShare: async (on) => {
    set({ autoDownloadOnShare: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.autoDownloadOnShare, on ? '1' : '0');
  },

  setDownloadNotificationsEnabled: async (on) => {
    set({ downloadNotificationsEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.downloadNotificationsEnabled, on ? '1' : '0');
  },

  setHiddenPassword: async (pw) => {
    const trimmed = pw.trim();
    if (trimmed.length < 4) {
      return; // minimum length enforced here too, not only in the UI
    }
    const { salt, hash } = await hashPassword(trimmed);
    set({ hiddenPwSalt: salt, hiddenPwHash: hash });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.hiddenPwSalt, salt);
    await setSetting(db, SETTINGS_KEYS.hiddenPwHash, hash);
  },

  clearHiddenPassword: async () => {
    set({ hiddenPwSalt: null, hiddenPwHash: null });
    const db = await openDatabase();
    await deleteSetting(db, SETTINGS_KEYS.hiddenPwSalt);
    await deleteSetting(db, SETTINGS_KEYS.hiddenPwHash);
  },

  verifyHiddenPassword: async (pw) => {
    const { hiddenPwSalt, hiddenPwHash } = get();
    if (hiddenPwSalt == null || hiddenPwHash == null) {
      return false;
    }
    const result = await verifyPassword(pw, hiddenPwSalt, hiddenPwHash);
    if (!result.ok) {
      return false;
    }
    // v4.2 — a legacy (single SHA-256) row that just verified is transparently
    // hardened to PBKDF2 with the SAME salt — no user action needed.
    if (result.upgrade) {
      set({ hiddenPwHash: result.upgrade.hash });
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.hiddenPwHash, result.upgrade.hash);
    }
    return true;
  },

  setBlockScreenshots: async (on) => {
    set({ blockScreenshots: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.blockScreenshots, on ? '1' : '0');
  },

  registerHiddenPwFailure: () => {
    const current: PwLockoutState = {
      fails: get().hiddenPwFails,
      lockedUntil: get().hiddenPwLockUntil,
    };
    const next = nextPwLockoutState(current, Date.now(), false);
    set({ hiddenPwFails: next.fails, hiddenPwLockUntil: next.lockedUntil });
    return next;
  },

  resetHiddenPwFailures: () => {
    set({ hiddenPwFails: 0, hiddenPwLockUntil: 0 });
  },
}));

/** Parses the stored list; the very first run after v2.3–v4.2 migrates the
 * old single-server settings into it (and persists the result). */
async function migrateCobaltServers(
  db: Parameters<typeof setSetting>[0],
  raw: string | null,
  legacyUrl: string | null,
  legacyKey: string | null,
): Promise<CobaltServer[]> {
  const stored = parseServersJson(raw);
  if (stored.length > 0 || !legacyUrl) {
    return stored;
  }
  const migrated = legacyToServers(legacyUrl, legacyKey);
  if (migrated.length > 0) {
    await setSetting(db, SETTINGS_KEYS.cobaltServers, serversToJson(migrated)).catch(() => {});
  }
  return migrated;
}

/** Derived: a hidden-folder password exists. */
export function hiddenHasPassword(s: Pick<SettingsState, 'hiddenPwHash'>): boolean {
  return s.hiddenPwHash != null;
}

export const settingsStore = {
  getState: useSettingsStore.getState,
  setState: useSettingsStore.setState,
};

export { DEFAULT_SPEED_OPTIONS };

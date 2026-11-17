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
import { isIconStyleId, type IconStyleId } from '../domain/iconStyle';
import { parseFontFamilyId, type FontFamilyId } from '../domain/fontFamily';
import { ACCENT_PRESETS } from '../ui/theme';
import { hashPasswordAsync, verifyPasswordAsync } from '../services/hiddenFolder';
import { nextPwLockoutState, type PwLockoutState } from '../domain/vaultCrypto';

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
  /** v6.4 — one icon SHAPE across the whole app (default keeps the designed
   *  filled/outline mix; outline/filled/sharp impose a single shape). */
  iconStyle: IconStyleId;
  /** v6.4 — the app-wide font family (applied by re-registering the
   *  canonical Cairo family names with the selected family's files). */
  fontFamily: FontFamilyId;

  // v2.1 — privacy & security
  appLockEnabled: boolean;
  lockTimeoutSec: LockTimeout;
  hiddenFolderVisible: boolean;
  hiddenPwSalt: string | null;
  hiddenPwHash: string | null;
  /** v2.2: try fingerprint FIRST when opening the hidden folder
   *  (password prompt stays as the fallback). */
  hiddenBiometricUnlock: boolean;

  // v6.0 — app-lock PIN (works WITH or WITHOUT biometrics)
  /** PBKDF2 salt + hash of the app-lock PIN (4 digits). Null = no PIN. */
  appLockPinSalt: string | null;
  appLockPinHash: string | null;
  /** Session-only wrong-PIN lockout for the lock screen (5 fails → 30s). */
  appLockPinFails: number;
  appLockPinLockUntil: number;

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

  /** v6.0 — auto-scroll: when ON, a video that ends advances the feed to the
   *  next item instead of looping. Persisted. v6.3 — default ON: sequential
   *  playback (search results, folder order) is the product's core ask now;
   *  users who prefer looping turn it off once from التشغيل. */
  autoScrollEnabled: boolean;

  /** v6.1 — picture-in-picture: when ON, the video the user is watching
   *  shrinks into a floating window when the app goes to the background
   *  (Android 12+). Persisted, default ON. */
  pipEnabled: boolean;

  /** v4.2 — session-only hidden-password lockout (super security): wrong
   * attempts + the cooldown deadline. Never persisted. */
  hiddenPwFails: number;
  hiddenPwLockUntil: number;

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
  /** v6.4 — persists the icon shape; takes effect on the next render. */
  setIconStyle: (style: IconStyleId) => Promise<void>;
  /** v6.4 — persists the font family. The LIVE swap (re-registering the
   *  canonical names) is driven by the appearance settings screen; this
   *  setter only owns the stored value. */
  setFontFamily: (family: FontFamilyId) => Promise<void>;

  setAppLockEnabled: (on: boolean) => Promise<void>;
  setLockTimeoutSec: (sec: LockTimeout) => Promise<void>;
  setHiddenFolderVisible: (visible: boolean) => Promise<void>;
  setHiddenBiometricUnlock: (on: boolean) => Promise<void>;
  setDailyDeleteEnabled: (on: boolean) => Promise<void>;
  setEdgeGesturesEnabled: (on: boolean) => Promise<void>;
  setAutoScrollEnabled: (on: boolean) => Promise<void>;
  setPipEnabled: (on: boolean) => Promise<void>;

  setHiddenPassword: (pw: string) => Promise<void>;
  clearHiddenPassword: () => Promise<void>;
  verifyHiddenPassword: (pw: string) => Promise<boolean>;

  /** v6.0 — app-lock PIN lifecycle. The PIN is exactly 4 digits. */
  setAppLockPin: (pin: string) => Promise<boolean>;
  clearAppLockPin: () => Promise<void>;
  verifyAppLockPin: (pin: string) => Promise<boolean>;
  /** Records a wrong PIN; returns the new lockout state (5th miss = 30s). */
  registerAppLockPinFailure: () => PwLockoutState;
  resetAppLockPinFailures: () => void;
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

  appLockPinSalt: null,
  appLockPinHash: null,
  appLockPinFails: 0,
  appLockPinLockUntil: 0,

  dailyDeleteEnabled: false,

  edgeGesturesEnabled: true,

  blockScreenshots: true, // v4.2 — super security default: ON
  autoScrollEnabled: true, // v6.3 — default ON (sequential playback)
  pipEnabled: true, // v6.1 — default ON (a video app's expected behavior)
  iconStyle: 'default', // v6.4 — the designed filled/outline mix
  fontFamily: 'cairo', // v6.4 — Cairo is the app's native look
  hiddenPwFails: 0,
  hiddenPwLockUntil: 0,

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
      autoScrollRaw,
      pipRaw,
      appPinSaltRaw,
      appPinHashRaw,
      iconStyleRaw,
      fontFamilyRaw,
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
      getSetting(db, SETTINGS_KEYS.autoScrollEnabled),
      getSetting(db, SETTINGS_KEYS.pipEnabled),
      getSetting(db, SETTINGS_KEYS.appLockPinSalt),
      getSetting(db, SETTINGS_KEYS.appLockPinHash),
      getSetting(db, SETTINGS_KEYS.iconStyle),
      getSetting(db, SETTINGS_KEYS.fontFamily),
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
      appLockPinSalt: appPinSaltRaw || null,
      appLockPinHash: appPinHashRaw || null,
      dailyDeleteEnabled: dailyDeleteRaw === '1', // default OFF — destructive
      edgeGesturesEnabled: edgeGesturesRaw !== '0', // default ON
      blockScreenshots: blockScreenshotsRaw !== '0', // v4.2 — default ON
      autoScrollEnabled: autoScrollRaw !== '0', // v6.3 — default ON (an explicit '0' keeps it off)
      pipEnabled: pipRaw !== '0', // v6.1 — default ON
      iconStyle: isIconStyleId(iconStyleRaw) ? iconStyleRaw : 'default', // v6.4
      fontFamily: parseFontFamilyId(fontFamilyRaw), // v6.4 — unknown → Cairo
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

  // v6.4 — appearance customization
  setIconStyle: async (style) => {
    set({ iconStyle: style });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.iconStyle, style);
  },
  setFontFamily: async (family) => {
    set({ fontFamily: family });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.fontFamily, family);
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

  setAutoScrollEnabled: async (on) => {
    set({ autoScrollEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.autoScrollEnabled, on ? '1' : '0');
  },

  setPipEnabled: async (on) => {
    set({ pipEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.pipEnabled, on ? '1' : '0');
  },

  setHiddenPassword: async (pw) => {
    const trimmed = pw.trim();
    if (trimmed.length < 4) {
      return; // minimum length enforced here too, not only in the UI
    }
    // v6.2 — chunked KDF: the set/change flow no longer freezes the UI for
    // the whole 100k rounds.
    const { salt, hash } = await hashPasswordAsync(trimmed);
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
    const result = await verifyPasswordAsync(pw, hiddenPwSalt, hiddenPwHash);
    if (!result.ok) {
      return false;
    }
    // v4.2 — a legacy (single SHA-256) row that just verified is transparently
    // hardened to PBKDF2 with the SAME salt — no user action needed.
    // v6.4 — a v2 row ground at the OLD 100k count is likewise re-hashed at
    // today's 20k: the very next verify is ~5× faster on weak phones.
    const rehash = result.upgrade ?? result.downgrade;
    if (rehash) {
      set({ hiddenPwHash: rehash.hash });
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.hiddenPwHash, rehash.hash);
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

  // v6.0 — app-lock PIN lifecycle (4 digits, PBKDF2, same KDF as the hidden
  // password but a SEPARATE salt+hash so the two secrets stay independent).
  // v6.2 — both paths use the CHUNKED KDF: the v6.1 one-shot froze the whole
  // app for the duration of the verify (the lock screen «didn't work").
  setAppLockPin: async (pin) => {
    const trimmed = pin.trim();
    if (!/^\d{4}$/.test(trimmed)) {
      return false; // the app-lock PIN is EXACTLY 4 digits
    }
    const { salt, hash } = await hashPasswordAsync(trimmed);
    set({ appLockPinSalt: salt, appLockPinHash: hash, appLockPinFails: 0, appLockPinLockUntil: 0 });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.appLockPinSalt, salt);
    await setSetting(db, SETTINGS_KEYS.appLockPinHash, hash);
    return true;
  },

  clearAppLockPin: async () => {
    set({ appLockPinSalt: null, appLockPinHash: null, appLockPinFails: 0, appLockPinLockUntil: 0 });
    const db = await openDatabase();
    await deleteSetting(db, SETTINGS_KEYS.appLockPinSalt);
    await deleteSetting(db, SETTINGS_KEYS.appLockPinHash);
  },

  verifyAppLockPin: async (pin) => {
    const { appLockPinSalt, appLockPinHash } = get();
    if (appLockPinSalt == null || appLockPinHash == null) {
      return false;
    }
    const result = await verifyPasswordAsync(pin.trim(), appLockPinSalt, appLockPinHash);
    // v6.4 — persist the 20k re-hash so the NEXT unlock is fast (the very
    // first verify of an old 100k row still pays its own stored count once).
    const rehash = result.downgrade;
    if (result.ok && rehash) {
      set({ appLockPinHash: rehash.hash });
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.appLockPinHash, rehash.hash);
    }
    return result.ok;
  },

  registerAppLockPinFailure: () => {
    const current: PwLockoutState = {
      fails: get().appLockPinFails,
      lockedUntil: get().appLockPinLockUntil,
    };
    const next = nextPwLockoutState(current, Date.now(), false);
    set({ appLockPinFails: next.fails, appLockPinLockUntil: next.lockedUntil });
    return next;
  },

  resetAppLockPinFailures: () => {
    set({ appLockPinFails: 0, appLockPinLockUntil: 0 });
  },
}));

/** v6.0 — the download feature was removed outright; its settings keys are
 *  simply ignored (leftover rows in old installs are never read). */
export const settingsStore = {
  getState: useSettingsStore.getState,
  setState: useSettingsStore.setState,
};

export { DEFAULT_SPEED_OPTIONS };

import { create } from 'zustand';
import { isFacadeKey } from '../services/facadeKey';
import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, deleteSetting, getSetting, setSetting } from '../data/settingsRepo';
import {
  DEFAULT_SPEED_OPTIONS,
  isDefaultSpeedOption,
  type DefaultSpeed,
} from '../domain/playbackRate';
import {
  isIconStyleId,
  isIconChipStyleId,
  isIconSizeScaleId,
  parseIconChipStyleId,
  parseIconSizeScaleId,
  type IconStyleId,
  type IconChipStyleId,
  type IconSizeScaleId,
} from '../domain/iconStyle';
import { normalizeSearchText } from '../domain/search';
import { ACCENT_PRESETS } from '../ui/theme';
import { HIDDEN_PW_MIN_LENGTH } from '../services/hiddenFolder';
import {
  hashPasswordRow,
  upgradeRowInBackground,
  verifyPasswordRow,
  withPasswordRowLock,
} from '../services/passwordRows';
import { hashAppPinAsync, verifyAppPinAsync } from '../services/appPin';
import { PW_MAX_ATTEMPTS, nextPwLockoutState, type PwLockoutState } from '../domain/vaultCrypto';
import { isReservedLockSecret } from '../domain/facadeArm';
import { isBiometricAvailable } from '../services/appLock';
import { appendErrorLog } from '../ui/errorLog';
import { isDecoySession } from './decoyStore';
import {
  encodePattern,
  isValidLockCombo,
  isValidPattern,
  migrateLegacyAppLock,
  normalizeLockCombo,
  parseLockMethodId,
  type LockMethodId,
} from '../domain/lockMethods';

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

/** v6.5 — how many recent searches the history keeps (and shows as chips). */
const SEARCH_HISTORY_LIMIT = 8;

/** Parses a persisted search-history JSON row; corrupt → empty. */
function parseSearchHistory(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((q): q is string => typeof q === 'string').slice(0, SEARCH_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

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
  /** v6.5 — global icon size scale (small/normal/large), applied in <Icon>. */
  iconSizeScale: IconSizeScaleId;
  /** v6.5 — the shape of tinted icon chips (rounded/square/circle), applied
   *  by the shared <IconChip>. */
  iconChipStyle: IconChipStyleId;

  // v6.5 — search customization
  /** Live suggestions (chips matching the typed letters) under the search. */
  searchSuggestionsEnabled: boolean;
  /** The idle hashtag row (top names + recent searches) under the search. */
  searchHashtagsEnabled: boolean;
  /** The persisted recent-search list (newest first, capped). */
  /** Persisted: start every app launch muted (default ON). */
  startMuted: boolean;
  searchHistory: string[];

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

  // v6.9 — the app lock's METHOD MODEL
  /** The active primary method; null = no lock method (lock off). */
  appLockMethod: LockMethodId | null;
  /** The biometric companion — legal only beside a secret method on a
   *  device with an enrolled biometric (domain/lockMethods owns the rule). */
  appLockBiometricAlso: boolean;
  /** Password secret (salted PBKDF2 rows, same scheme as the hidden-folder
   *  password). Null = not set. */
  appLockPasswordSalt: string | null;
  appLockPasswordHash: string | null;
  /** Pattern secret — the encoded dot order ("0-4-8") salted + PBKDF2'd. */
  appLockPatternSalt: string | null;
  appLockPatternHash: string | null;
  /** The SHARED WRONG-ATTEMPT lockout, method-agnostic (5 fails → 30s
   *  cooldown). L-08: now PERSISTED — swiping the app away from recents
   *  must not reset the cooldown (hydrate restores a live deadline). */
  appLockFails: number;
  /** Escalation step of the app-lock lockout (persisted). */
  appLockLevel: number;
  appLockLockUntil: number;

  // v2.2 — daily deletion
  /** When ON: at the first app open of each day, fully-watched videos are
   *  deleted from the DEVICE gallery (library rows survive as missing). */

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

  /** v4.2 — hidden-folder password lockout (super security): wrong attempts
   * + the cooldown deadline. Persisted like the app-lock one
   * (persistHiddenPwFailures, restored by hydrate) so an app restart cannot
   * reset the cooldown. */
  hiddenPwFails: number;
  hiddenPwLevel: number;
  hiddenPwLockUntil: number;

  hydrate: () => Promise<void>;
  /** v3.1 — flips the SESSION mute state. Not persisted: a full app kill is
   *  the only thing that returns the app to its muted cold start. */
  setMuted: (muted: boolean) => void;
  /** Persists the «start muted» preference (does not touch this session). */
  setStartMuted: (on: boolean) => Promise<void>;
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
  /** v6.5 — persists the icon size scale. */
  setIconSizeScale: (scale: IconSizeScaleId) => Promise<void>;
  /** v6.5 — persists the icon chip shape. */
  setIconChipStyle: (style: IconChipStyleId) => Promise<void>;

  // v6.5 — search customization
  setSearchSuggestionsEnabled: (on: boolean) => Promise<void>;
  setSearchHashtagsEnabled: (on: boolean) => Promise<void>;
  /** Records a committed search (submit / suggestion / result tap):
   *  deduped by the normalized form, newest first, capped. */
  recordSearchQuery: (query: string) => Promise<void>;
  clearSearchHistory: () => Promise<void>;

  // v6.10.2 (S-10) — setAppLockEnabled is GONE: the v6.9 method model is
  // the only way to change the lock (enableAppLock(method, biometricAlso) /
  // disableAppLock()); the old action wrote app_lock_enabled without a
  // method and would have resurrected exactly the corrupt half-state the
  // L-05 hydrate guard exists to clean up.
  setLockTimeoutSec: (sec: LockTimeout) => Promise<void>;
  setHiddenFolderVisible: (visible: boolean) => Promise<void>;
  setHiddenBiometricUnlock: (on: boolean) => Promise<void>;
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

  // v6.9 — the method-model app lock
  /** Turns the lock ON with a chosen method (+ optional biometric
   *  companion, clamped to the legal combos). Callers verify secrets
   *  BEFORE calling; this only records the outcome. L-06: also wipes the
   *  OTHER methods' secret rows — exactly one secret may exist. */
  enableAppLock: (method: LockMethodId, biometricAlso: boolean) => Promise<void>;
  /** Turns the lock OFF and wipes EVERY app-lock secret (the UI verified
   *  the primary method first). */
  disableAppLock: () => Promise<void>;
  /** L-06 — wipes the salt+hash rows of every method EXCEPT the active one
   *  (all three when no secret method is active): a cancelled setup must
   *  not leave a dangling secret in SQLite. */
  purgeInactiveAppLockSecrets: () => Promise<void>;
  /** Flips the biometric companion (callers run the needed proofs first). */
  setAppLockBiometricAlso: (on: boolean) => Promise<void>;
  /** Sets the password secret (min 8 chars, salted PBKDF2 row). */
  setAppLockPassword: (pw: string) => Promise<boolean>;
  verifyAppLockPassword: (pw: string) => Promise<boolean>;
  /** Sets the pattern secret (min 4 unique dots; stored encoded + hashed). */
  setAppLockPattern: (points: number[]) => Promise<boolean>;
  verifyAppLockPattern: (points: number[]) => Promise<boolean>;
  /** Dispatches to the ACTIVE method's verifier (biometric has no secret). */
  verifyAppLockSecret: (secret: string) => Promise<boolean>;
  /** Records a wrong attempt for ANY method; returns the lockout state
   *  (5th miss = 30s cooldown). */
  registerAppLockFailure: () => PwLockoutState;
  resetAppLockFailures: () => void;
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

/** L-08 — persists the shared wrong-attempt counter (fire-and-forget: the
 *  lockout UI never awaits a DB write; a lost write only softens ONE
 *  cooldown on the next boot, it can never lock anyone out). */
function persistAppLockFailures(fails: number, lockUntil: number, level = 0): void {
  void (async () => {
    try {
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.appLockFails, String(fails));
      await setSetting(db, SETTINGS_KEYS.appLockLockUntil, String(lockUntil));
      await setSetting(db, SETTINGS_KEYS.appLockLevel, String(level));
    } catch {
      // Diagnostics must never break the lockout flow.
    }
  })();
}

/** The same persistence for the HIDDEN-FOLDER password lockout: until this
 *  existed the counter lived only in memory, so killing the app after 4
 *  wrong hidden passwords handed out 4 fresh tries on the next launch (the
 *  exact bypass L-08 closed for the app lock). */
function persistHiddenPwFailures(fails: number, lockUntil: number, level = 0): void {
  void (async () => {
    try {
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.hiddenPwFails, String(fails));
      await setSetting(db, SETTINGS_KEYS.hiddenPwLockUntil, String(lockUntil));
      await setSetting(db, SETTINGS_KEYS.hiddenPwLevel, String(level));
    } catch {
      // Diagnostics must never break the lockout flow.
    }
  })();
}

let muteSeeded = false;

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
  // v6.9 — the method-model app lock (null method = the lock is off)
  appLockMethod: null,
  appLockBiometricAlso: false,
  appLockPasswordSalt: null,
  appLockPasswordHash: null,
  appLockPatternSalt: null,
  appLockPatternHash: null,
  appLockFails: 0,
  appLockLevel: 0,
  appLockLockUntil: 0,

  edgeGesturesEnabled: true,

  blockScreenshots: true, // v4.2 — super security default: ON
  autoScrollEnabled: true, // v6.3 — default ON (sequential playback)
  pipEnabled: false, // v7.0.1 — default OFF: a floating window that keeps playing sound after leaving the app read as a bug
  iconStyle: 'default', // v6.4 — the designed filled/outline mix
  iconSizeScale: 'normal', // v6.5 — 1:1 glyph sizes
  iconChipStyle: 'rounded', // v6.5 — the v6.2 rounded-square chip look
  searchSuggestionsEnabled: true, // v6.5 — live suggestions ON by default
  searchHashtagsEnabled: true, // v6.5 — the idle hashtag row ON by default
  startMuted: true, // default ON: the app starts silent
  searchHistory: [], // v6.5 — persisted, capped at 8
  hiddenPwFails: 0,
  hiddenPwLevel: 0,
  hiddenPwLockUntil: 0,

  hydrate: async () => {
    const db = await openDatabase();
    // Deterministic order — tests rely on it:
    // haptics, speed, hideWatched, appLockEnabled, lockTimeoutSec,
    // hiddenFolderVisible, hiddenPwSalt, hiddenPwHash, accentColor,
    // showActionLabels, showFolderChip, showFilename, progressThickness,
    // hiddenBiometricUnlock, cobaltServers (+ the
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
      edgeGesturesRaw,
      blockScreenshotsRaw,
      autoScrollRaw,
      appPinSaltRaw,
      appPinHashRaw,
      iconStyleRaw,
      iconSizeScaleRaw,
      iconChipStyleRaw,
      searchSuggestionsRaw,
      searchHashtagsRaw,
      searchHistoryRaw,
      appLockMethodRaw,
      appLockBiometricAlsoRaw,
      appPwSaltRaw,
      appPwHashRaw,
      appPatternSaltRaw,
      appPatternHashRaw,
      appLockFailsRaw,
      appLockLockUntilRaw,
      hiddenPwFailsRaw,
      hiddenPwLockUntilRaw,
      startMutedRaw,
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
      getSetting(db, SETTINGS_KEYS.edgeGesturesEnabled),
      getSetting(db, SETTINGS_KEYS.blockScreenshots),
      getSetting(db, SETTINGS_KEYS.autoScrollEnabled),
      getSetting(db, SETTINGS_KEYS.appLockPinSalt),
      getSetting(db, SETTINGS_KEYS.appLockPinHash),
      getSetting(db, SETTINGS_KEYS.iconStyle),
      getSetting(db, SETTINGS_KEYS.iconSizeScale),
      getSetting(db, SETTINGS_KEYS.iconChipStyle),
      getSetting(db, SETTINGS_KEYS.searchSuggestionsEnabled),
      getSetting(db, SETTINGS_KEYS.searchHashtagsEnabled),
      getSetting(db, SETTINGS_KEYS.searchHistory),
      getSetting(db, SETTINGS_KEYS.appLockMethod),
      getSetting(db, SETTINGS_KEYS.appLockBiometricAlso),
      getSetting(db, SETTINGS_KEYS.appLockPasswordSalt),
      getSetting(db, SETTINGS_KEYS.appLockPasswordHash),
      getSetting(db, SETTINGS_KEYS.appLockPatternSalt),
      getSetting(db, SETTINGS_KEYS.appLockPatternHash),
      getSetting(db, SETTINGS_KEYS.appLockFails),
      getSetting(db, SETTINGS_KEYS.appLockLockUntil),
      getSetting(db, SETTINGS_KEYS.hiddenPwFails),
      getSetting(db, SETTINGS_KEYS.hiddenPwLockUntil),
      getSetting(db, SETTINGS_KEYS.startMuted),
    ]);

    // ── v6.9 — the METHOD MODEL hydrate + legacy migration ──────────────────
    // Pre-method installs knew only «enabled» (+ an optional PIN): they map
    // onto the model once, here, and the new rows are persisted so this
    // branch never runs again (see domain/lockMethods.migrateLegacyAppLock).
    const legacyEnabled = appLockRaw === '1';
    let appLockEnabled = appLockRaw === '1';
    let appLockMethod = parseLockMethodId(appLockMethodRaw);
    let appLockBiometricAlso = appLockBiometricAlsoRaw === '1';
    if (legacyEnabled) {
      if (appLockMethod == null) {
        const migrated = migrateLegacyAppLock(
          true,
          (appPinHashRaw ?? '') !== '',
          await isBiometricAvailable(),
        );
        if (migrated) {
          appLockMethod = migrated.primary;
          appLockBiometricAlso = migrated.biometricAlso;
          await setSetting(db, SETTINGS_KEYS.appLockMethod, appLockMethod);
          await setSetting(
            db,
            SETTINGS_KEYS.appLockBiometricAlso,
            appLockBiometricAlso ? '1' : '0',
          );
        }
      } else {
        // A method-model row: clamp the companion against the LIVE hardware
        // (state only — the row survives, so re-enrolling a fingerprint
        // restores the companion on the next hydrate).
        appLockBiometricAlso = normalizeLockCombo(
          appLockMethod,
          appLockBiometricAlso,
          await isBiometricAvailable(),
        ).biometricAlso;
      }
    } else {
      // The lock is off: a stale method row means nothing while disabled.
      appLockMethod = null;
      appLockBiometricAlso = false;
    }

    // ── L-05 — fail OPEN on an unanswerable lock ───────────────────────────
    // A secret method whose salt/hash row is MISSING (corrupt upgrade,
    // tampered DB) can never verify; keeping the lock enabled would strand
    // the legitimate owner outside the app FOREVER. Tampering with SQLite
    // already requires root/reinstall, so failing open helps no attacker —
    // it only rescues the owner. Disable + persist + leave a trail.
    const secretRowMissing =
      appLockEnabled &&
      ((appLockMethod === 'pin' && (!(appPinSaltRaw ?? '') || !(appPinHashRaw ?? ''))) ||
        (appLockMethod === 'password' && (!(appPwSaltRaw ?? '') || !(appPwHashRaw ?? ''))) ||
        (appLockMethod === 'pattern' &&
          (!(appPatternSaltRaw ?? '') || !(appPatternHashRaw ?? ''))));
    if (secretRowMissing) {
      appendErrorLog({
        message: `[appLock] hydrate: ${appLockMethod} secret row missing on an enabled lock — failing open (lock disabled)`,
      });
      appLockEnabled = false;
      appLockMethod = null;
      appLockBiometricAlso = false;
      await setSetting(db, SETTINGS_KEYS.appLockEnabled, '0');
      await deleteSetting(db, SETTINGS_KEYS.appLockMethod);
      await deleteSetting(db, SETTINGS_KEYS.appLockBiometricAlso);
    }

    // ── L-08 — restore a LIVE lockout deadline (a stale one reads as 0) ─────
    const storedLockUntil = Number(appLockLockUntilRaw);
    const appLockLockUntil =
      Number.isFinite(storedLockUntil) && storedLockUntil > Date.now() ? storedLockUntil : 0;
    // The run counter survives a restart even with no live cooldown: killing
    // the app after 4 wrong tries must not hand out 4 fresh tries each time.
    // (A lockout resets it to 0 when it engages, so a stored value is mid-run.)
    const appLockFails = Math.min(
      PW_MAX_ATTEMPTS - 1,
      Math.max(0, Math.floor(Number(appLockFailsRaw) || 0)),
    );
    // The escalation step survives a restart (a success is the only reset).
    const appLockLevel = Math.max(
      0,
      Math.floor(Number(await getSetting(db, SETTINGS_KEYS.appLockLevel)) || 0),
    );
    // The hidden-folder password lockout follows the same restore rules: a
    // stale deadline reads as 0, the mid-run counter is clamped below the
    // cap, and the escalation ladder survives a restart.
    const storedHiddenLockUntil = Number(hiddenPwLockUntilRaw);
    const hiddenPwLockUntil =
      Number.isFinite(storedHiddenLockUntil) && storedHiddenLockUntil > Date.now()
        ? storedHiddenLockUntil
        : 0;
    const hiddenPwFails = Math.min(
      PW_MAX_ATTEMPTS - 1,
      Math.max(0, Math.floor(Number(hiddenPwFailsRaw) || 0)),
    );
    const hiddenPwLevel = Math.max(
      0,
      Math.floor(Number(await getSetting(db, SETTINGS_KEYS.hiddenPwLevel)) || 0),
    );

    set({
      hydrated: true,
      hapticsEnabled: hapticsRaw !== '0',
      defaultSpeed: parseSpeed(speedRaw),
      hideWatched: hideRaw === '1',
      appLockEnabled,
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
      appLockMethod,
      appLockBiometricAlso,
      appLockPasswordSalt: appPwSaltRaw || null,
      appLockPasswordHash: appPwHashRaw || null,
      appLockPatternSalt: appPatternSaltRaw || null,
      appLockPatternHash: appPatternHashRaw || null,
      appLockFails,
      appLockLevel,
      appLockLockUntil,
      hiddenPwFails,
      hiddenPwLevel,
      hiddenPwLockUntil,
      edgeGesturesEnabled: edgeGesturesRaw !== '0', // default ON
      blockScreenshots: blockScreenshotsRaw !== '0', // v4.2 — default ON
      autoScrollEnabled: autoScrollRaw !== '0', // v6.3 — default ON (an explicit '0' keeps it off)
      // v7.0.8 — PiP is OFF for good, whatever an older build stored: a saved '1'
      // armed the native auto-enter, and the native layer deliberately does NOT
      // pause a PiP candidate when the app is left (it expects a window).
      pipEnabled: false,
      iconStyle: isIconStyleId(iconStyleRaw) ? iconStyleRaw : 'default', // v6.4
      iconSizeScale: parseIconSizeScaleId(iconSizeScaleRaw), // v6.5
      iconChipStyle: parseIconChipStyleId(iconChipStyleRaw), // v6.5
      searchSuggestionsEnabled: searchSuggestionsRaw !== '0', // v6.5 — default ON
      searchHashtagsEnabled: searchHashtagsRaw !== '0', // v6.5 — default ON
      searchHistory: parseSearchHistory(searchHistoryRaw), // v6.5
      startMuted: startMutedRaw !== '0', // default ON (an explicit '0' starts with sound)
      // The session's sound state is seeded ONCE per process from the
      // setting; a later reload must never re-mute (or un-mute) mid-session.
      ...(muteSeeded ? {} : { muted: startMutedRaw !== '0' }),
    });
    muteSeeded = true;
  },

  setMuted: (muted) => {
    // Session value: no DB write. Survives navigation and backgrounding by
    // design; the next launch starts from the persisted `startMuted`.
    set({ muted });
  },

  setStartMuted: async (on) => {
    set({ startMuted: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.startMuted, on ? '1' : '0');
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
  // v6.5 — icon customization, round two
  setIconSizeScale: async (scale) => {
    if (!isIconSizeScaleId(scale)) {
      return;
    }
    set({ iconSizeScale: scale });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.iconSizeScale, scale);
  },
  setIconChipStyle: async (style) => {
    if (!isIconChipStyleId(style)) {
      return;
    }
    set({ iconChipStyle: style });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.iconChipStyle, style);
  },

  // v6.5 — search customization
  setSearchSuggestionsEnabled: async (on) => {
    set({ searchSuggestionsEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.searchSuggestionsEnabled, on ? '1' : '0');
  },
  setSearchHashtagsEnabled: async (on) => {
    set({ searchHashtagsEnabled: on });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.searchHashtagsEnabled, on ? '1' : '0');
  },
  recordSearchQuery: async (query) => {
    const clean = query.trim();
    // A decoy session must not write into the real search history.
    if (!clean || isDecoySession()) {
      return;
    }
    const next = [
      clean,
      ...get().searchHistory.filter((q) => normalizeSearchText(q) !== normalizeSearchText(clean)),
    ].slice(0, SEARCH_HISTORY_LIMIT);
    set({ searchHistory: next });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.searchHistory, JSON.stringify(next));
  },
  clearSearchHistory: async () => {
    if (isDecoySession()) {
      return;
    }
    set({ searchHistory: [] });
    const db = await openDatabase();
    await deleteSetting(db, SETTINGS_KEYS.searchHistory);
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
    // H-18 (تقرير المرحلة 6) — hash the RAW password: leading/trailing
    // spaces are content now (the old trim silently accepted " 1234 " as
    // "1234", weakening such passwords). The VERIFY side keeps a trimmed
    // retry purely as backward compatibility for pre-fix rows.
    if (pw.length < HIDDEN_PW_MIN_LENGTH) {
      return; // minimum length enforced here too, not only in the UI
    }
    // v6.2 — chunked KDF: the set/change flow no longer freezes the UI for
    // the whole 100k rounds.
    const { salt, hash } = await hashPasswordRow(pw);
    await withPasswordRowLock(async () => {
      set({
        hiddenPwSalt: salt,
        hiddenPwHash: hash,
        hiddenPwFails: 0,
        hiddenPwLockUntil: 0,
        hiddenPwLevel: 0,
      });
      // A NEW password starts with a clean slate: a persisted cooldown of the
      // old secret must not block the first verify of the new one.
      persistHiddenPwFailures(0, 0);
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.hiddenPwSalt, salt);
      await setSetting(db, SETTINGS_KEYS.hiddenPwHash, hash);
    });
  },

  clearHiddenPassword: async () => {
    await withPasswordRowLock(async () => {
      set({
        hiddenPwSalt: null,
        hiddenPwHash: null,
        hiddenPwFails: 0,
        hiddenPwLockUntil: 0,
        hiddenPwLevel: 0,
      });
      persistHiddenPwFailures(0, 0);
      const db = await openDatabase();
      await deleteSetting(db, SETTINGS_KEYS.hiddenPwSalt);
      await deleteSetting(db, SETTINGS_KEYS.hiddenPwHash);
    });
  },

  verifyHiddenPassword: async (pw) => {
    const { hiddenPwSalt, hiddenPwHash } = get();
    if (hiddenPwSalt == null || hiddenPwHash == null) {
      return false;
    }
    const result = await verifyPasswordRow(pw, hiddenPwSalt, hiddenPwHash);
    if (!result.ok) {
      return false;
    }
    // A legacy row, or a count far from what this phone can afford, is
    // re-hashed in the BACKGROUND after this success: written, read back and
    // proven before the old row goes (services/passwordRows).
    void upgradeRowInBackground(result, pw, hiddenPwSalt, hiddenPwHash, {
      key: SETTINGS_KEYS.hiddenPwHash,
      current: () => get().hiddenPwHash,
      apply: (row) => set({ hiddenPwHash: row.hash }),
    });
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
      level: get().hiddenPwLevel,
    };
    const next = nextPwLockoutState(current, Date.now(), false);
    set({
      hiddenPwFails: next.fails,
      hiddenPwLockUntil: next.lockedUntil,
      hiddenPwLevel: next.level ?? 0,
    });
    // L-08 — a force-close must NOT bypass the hidden-folder cooldown either.
    persistHiddenPwFailures(next.fails, next.lockedUntil, next.level ?? 0);
    return next;
  },

  resetHiddenPwFailures: () => {
    set({ hiddenPwFails: 0, hiddenPwLockUntil: 0, hiddenPwLevel: 0 });
    // L-08 — keep the persisted rows in sync (a success clears them).
    persistHiddenPwFailures(0, 0);
  },

  // v6.0 — app-lock PIN lifecycle (4 digits, salted hash, separate from the
  // hidden-folder password). v6.2 moved the KDF to the chunked grinder;
  // v6.5 moves the PIN to its OWN scheme (services/appPin): one NATIVE
  // SHA-256 (pin1$) — a 4-digit secret gains nothing from PBKDF2 (10k
  // possibilities brute-force offline regardless; the ONLINE 5-tries→‑30s
  // lockout is the real defense and stays) while JS PBKDF2 on Hermes cost
  // the user SECONDS per unlock. Legacy rows verify once through the chunked
  // path and transparently re-hash to pin1$.
  setAppLockPin: async (pin) => {
    const trimmed = pin.trim();
    if (!/^\d{4}$/.test(trimmed)) {
      return false; // the app-lock PIN is EXACTLY 4 digits
    }
    const { salt, hash } = await hashAppPinAsync(trimmed);
    set({
      appLockPinSalt: salt,
      appLockPinHash: hash,
      appLockFails: 0,
      appLockLockUntil: 0,
      appLockLevel: 0,
    });
    persistAppLockFailures(0, 0); // L-08 — the reset rides the write too
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.appLockPinSalt, salt);
    await setSetting(db, SETTINGS_KEYS.appLockPinHash, hash);
    return true;
  },

  clearAppLockPin: async () => {
    set({
      appLockPinSalt: null,
      appLockPinHash: null,
      appLockFails: 0,
      appLockLockUntil: 0,
      appLockLevel: 0,
    });
    const db = await openDatabase();
    await deleteSetting(db, SETTINGS_KEYS.appLockPinSalt);
    await deleteSetting(db, SETTINGS_KEYS.appLockPinHash);
  },

  verifyAppLockPin: async (pin) => {
    const { appLockPinSalt, appLockPinHash } = get();
    if (appLockPinSalt == null || appLockPinHash == null) {
      return false;
    }
    const result = await verifyAppPinAsync(pin.trim(), appLockPinSalt, appLockPinHash);
    // v6.5 — persist the pin1$ re-hash so every unlock after the first is
    // INSTANT (the very first verify of a pre-v6.5 PBKDF2 row still pays its
    // own stored iteration count once, then never again).
    if (result.ok && result.upgrade) {
      set({ appLockPinSalt: result.upgrade.salt, appLockPinHash: result.upgrade.hash });
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.appLockPinSalt, result.upgrade.salt);
      await setSetting(db, SETTINGS_KEYS.appLockPinHash, result.upgrade.hash);
    }
    return result.ok;
  },

  // ── v6.9 — the method-model app lock ────────────────────────────────────

  enableAppLock: async (method, biometricAlso) => {
    // The companion is only ever recorded when the combo is legal
    // (domain/lockMethods owns the rule; a stale enrollment fails closed).
    const allowed = biometricAlso && method !== 'biometric' ? await isBiometricAvailable() : false;
    set({
      appLockEnabled: true,
      appLockMethod: method,
      appLockBiometricAlso: allowed,
      appLockFails: 0,
      appLockLevel: 0,
      appLockLockUntil: 0,
    });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.appLockEnabled, '1');
    await setSetting(db, SETTINGS_KEYS.appLockMethod, method);
    await setSetting(db, SETTINGS_KEYS.appLockBiometricAlso, allowed ? '1' : '0');
    // L-06 — exactly ONE secret may exist: wipe the rows of the OTHER
    // methods (switching pin→password used to leave the old pin salt+hash
    // behind in SQLite forever).
    await get().purgeInactiveAppLockSecrets();
    {
      // prompt 5 — a decoy only makes sense next to a lock of the SAME method
      const decoyKind = await getSetting(db, SETTINGS_KEYS.decoyKind);
      const stored = decoyKind ?? 'pin';
      if (stored !== method) {
        await deleteSetting(db, SETTINGS_KEYS.decoyPinSalt);
        await deleteSetting(db, SETTINGS_KEYS.decoyPinHash);
        await deleteSetting(db, SETTINGS_KEYS.decoyKind);
      }
    }
    persistAppLockFailures(0, 0);
  },

  disableAppLock: () =>
    withPasswordRowLock(async () => {
      set({
        appLockEnabled: false,
        appLockMethod: null,
        appLockBiometricAlso: false,
        appLockPinSalt: null,
        appLockPinHash: null,
        appLockPasswordSalt: null,
        appLockPasswordHash: null,
        appLockPatternSalt: null,
        appLockPatternHash: null,
        appLockFails: 0,
        appLockLevel: 0,
        appLockLockUntil: 0,
      });
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.appLockEnabled, '0');
      await deleteSetting(db, SETTINGS_KEYS.appLockMethod);
      await deleteSetting(db, SETTINGS_KEYS.appLockBiometricAlso);
      await deleteSetting(db, SETTINGS_KEYS.appLockPinSalt);
      await deleteSetting(db, SETTINGS_KEYS.appLockPinHash);
      await deleteSetting(db, SETTINGS_KEYS.appLockPasswordSalt);
      await deleteSetting(db, SETTINGS_KEYS.appLockPasswordHash);
      await deleteSetting(db, SETTINGS_KEYS.appLockPatternSalt);
      await deleteSetting(db, SETTINGS_KEYS.appLockPatternHash);
      // prompt 5 — the decoy PIN lives and dies with the PIN lock
      await deleteSetting(db, SETTINGS_KEYS.decoyPinSalt);
      await deleteSetting(db, SETTINGS_KEYS.decoyPinHash);
      await deleteSetting(db, SETTINGS_KEYS.decoyKind);
      // L-08 — the lockout rows follow the lock: a fresh enable starts clean.
      await deleteSetting(db, SETTINGS_KEYS.appLockFails);
      await deleteSetting(db, SETTINGS_KEYS.appLockLockUntil);
    }),

  purgeInactiveAppLockSecrets: () =>
    withPasswordRowLock(async () => {
      const { appLockMethod } = get();
      const wipe: Partial<SettingsState> = {};
      if (appLockMethod !== 'pin') {
        wipe.appLockPinSalt = null;
        wipe.appLockPinHash = null;
      }
      if (appLockMethod !== 'password') {
        wipe.appLockPasswordSalt = null;
        wipe.appLockPasswordHash = null;
      }
      if (appLockMethod !== 'pattern') {
        wipe.appLockPatternSalt = null;
        wipe.appLockPatternHash = null;
      }
      set(wipe);
      const db = await openDatabase();
      if (appLockMethod !== 'pin') {
        await deleteSetting(db, SETTINGS_KEYS.appLockPinSalt);
        await deleteSetting(db, SETTINGS_KEYS.appLockPinHash);
      }
      if (appLockMethod !== 'password') {
        await deleteSetting(db, SETTINGS_KEYS.appLockPasswordSalt);
        await deleteSetting(db, SETTINGS_KEYS.appLockPasswordHash);
      }
      if (appLockMethod !== 'pattern') {
        await deleteSetting(db, SETTINGS_KEYS.appLockPatternSalt);
        await deleteSetting(db, SETTINGS_KEYS.appLockPatternHash);
      }
    }),

  setAppLockBiometricAlso: async (on) => {
    const { appLockMethod } = get();
    if (appLockMethod == null || appLockMethod === 'biometric') {
      return; // no secret method beside — the combo cannot exist
    }
    // Turning ON re-checks the hardware (and the combo rule); turning OFF
    // is always legal.
    const value = on ? await isBiometricAvailable() : false;
    if (!isValidLockCombo(appLockMethod, value, true) && value) {
      return;
    }
    set({ appLockBiometricAlso: value });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.appLockBiometricAlso, value ? '1' : '0');
  },

  setAppLockPassword: async (pw) => {
    const trimmed = pw.trim();
    // L-02 — the app-lock password spec is 8+ chars (was 4 — the UI hint
    // and the store floor disagreed with the security spec).
    if (trimmed.length < 8) {
      return false; // minimum length enforced here too, not only in the UI
    }
    // The facade arm text («123») is reserved: typing it inside a facade is
    // step 1 of the lock-screen sequence, never an unlock. (Already
    // impossible under the 8-char floor — kept explicit, see facadeArm.)
    if (isReservedLockSecret(trimmed)) {
      return false;
    }
    // The facade entry key (customizable digits, 3 to 8) may never double as
    // the lock password: typed in a facade it would arm instead of unlock.
    if (await isFacadeKey(trimmed)) {
      return false;
    }
    // Same salted PBKDF2 scheme as the hidden-folder password (v6.9 spec).
    const { salt, hash } = await hashPasswordRow(trimmed);
    await withPasswordRowLock(async () => {
      set({
        appLockPasswordSalt: salt,
        appLockPasswordHash: hash,
        appLockFails: 0,
        appLockLevel: 0,
        appLockLockUntil: 0,
      });
      persistAppLockFailures(0, 0); // L-08 — the reset rides the write too
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.appLockPasswordSalt, salt);
      await setSetting(db, SETTINGS_KEYS.appLockPasswordHash, hash);
    });
    return true;
  },

  verifyAppLockPassword: async (pw) => {
    const { appLockPasswordSalt, appLockPasswordHash } = get();
    if (appLockPasswordSalt == null || appLockPasswordHash == null) {
      return false;
    }
    const result = await verifyPasswordRow(pw, appLockPasswordSalt, appLockPasswordHash);
    if (!result.ok) {
      return false;
    }
    void upgradeRowInBackground(result, pw, appLockPasswordSalt, appLockPasswordHash, {
      key: SETTINGS_KEYS.appLockPasswordHash,
      current: () => get().appLockPasswordHash,
      apply: (row) => set({ appLockPasswordHash: row.hash }),
    });
    return true;
  },

  setAppLockPattern: async (points) => {
    if (!isValidPattern(points)) {
      return false; // 4..9 unique dots — enforced here too, not only in the UI
    }
    // The ENCODED dot order is the secret; it is salted + PBKDF2'd exactly
    // like the hidden-folder password (never stored in the clear).
    const { salt, hash } = await hashAppPinAsync(encodePattern(points));
    set({
      appLockPatternSalt: salt,
      appLockPatternHash: hash,
      appLockFails: 0,
      appLockLevel: 0,
      appLockLockUntil: 0,
    });
    persistAppLockFailures(0, 0); // L-08 — the reset rides the write too
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.appLockPatternSalt, salt);
    await setSetting(db, SETTINGS_KEYS.appLockPatternHash, hash);
    return true;
  },

  verifyAppLockPattern: async (points) => {
    const { appLockPatternSalt, appLockPatternHash } = get();
    if (appLockPatternSalt == null || appLockPatternHash == null) {
      return false;
    }
    if (!isValidPattern(points)) {
      return false;
    }
    const result = await verifyAppPinAsync(
      encodePattern(points),
      appLockPatternSalt,
      appLockPatternHash,
    );
    if (!result.ok) {
      return false;
    }
    const rehash = result.upgrade;
    if (rehash) {
      set({ appLockPatternSalt: rehash.salt, appLockPatternHash: rehash.hash });
      const db = await openDatabase();
      await setSetting(db, SETTINGS_KEYS.appLockPatternSalt, rehash.salt);
      await setSetting(db, SETTINGS_KEYS.appLockPatternHash, rehash.hash);
    }
    return true;
  },

  verifyAppLockSecret: async (secret) => {
    const { appLockMethod } = get();
    switch (appLockMethod) {
      case 'pin':
        return get().verifyAppLockPin(secret);
      case 'password':
        return get().verifyAppLockPassword(secret);
      case 'pattern':
        // The pattern arrives as the ENCODED dot order ("0-4-8").
        return get().verifyAppLockPattern(secret.split('-').map(Number));
      default:
        return false; // biometric carries no secret to verify here
    }
  },

  registerAppLockFailure: () => {
    const current: PwLockoutState = {
      fails: get().appLockFails,
      lockedUntil: get().appLockLockUntil,
      level: get().appLockLevel,
    };
    const next = nextPwLockoutState(current, Date.now(), false);
    set({
      appLockFails: next.fails,
      appLockLockUntil: next.lockedUntil,
      appLockLevel: next.level ?? 0,
    });
    // L-08 — a force-close must NOT bypass the cooldown.
    persistAppLockFailures(next.fails, next.lockedUntil, next.level ?? 0);
    return next;
  },

  resetAppLockFailures: () => {
    set({ appLockFails: 0, appLockLockUntil: 0, appLockLevel: 0 });
    // L-08 — keep the persisted rows in sync (a success clears them).
    persistAppLockFailures(0, 0);
  },
}));

/** v6.0 — the download feature was removed outright; its settings keys are
 *  simply ignored (leftover rows in old installs are never read). */
export const settingsStore = {
  getState: useSettingsStore.getState,
  setState: useSettingsStore.setState,
};

export { DEFAULT_SPEED_OPTIONS };

import { useCallback, useEffect, useState } from 'react';
import { useSettingsStore } from '@/state/settingsStore';
import { useLockStore } from '@/state/lockStore';
import { useUiStore } from '@/state/uiStore';
import { useVaultStore } from '@/state/vaultStore';
import { migrateVaultToEncrypted } from '@/services/vaultCrypto';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { DecoyPinSection } from '@/features/settings/DecoyPinSection';
import { FacadeKeySection } from '@/features/settings/FacadeKeySection';
import { AppIconSection } from '@/features/settings/AppIconSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import {
  PasswordPrompt,
  type PasswordPromptMode,
} from '@/features/security/PasswordPrompt';
import { PinPadSheet, type PinPadMode } from '@/features/security/PinPadSheet';
import { PasswordSheet, type PasswordSheetMode, type SecretSheetResult } from '@/features/security/PasswordSheet';
import { PatternSheet, type PatternSheetMode } from '@/features/security/PatternSheet';
import { useHiddenAccess } from '@/features/security/useHiddenAccess';
import { isBiometricAvailable, authenticateUser } from '@/services/appLock';
import { canAddBiometric, type LockMethodId } from '@/domain/lockMethods';
import { appendErrorLog } from '@/ui/errorLog';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: الخصوصية والأمان.
 *
 * v6.9 — THE APP LOCK IS REDESIGNED around the method model
 * (domain/lockMethods): a four-way picker (رمز / كلمة سر / نقش / بصمة) plus
 * an «إضافة البصمة» companion toggle that only exists for the legal combos
 * (a secret method on a device with an enrolled biometric).
 *
 * The activation sequence: pick a method → set the secret with a confirm →
 * (if the biometric was requested) ONE biometric proof that it works → the
 * lock turns on. Disabling verifies the PRIMARY method (never a biometric
 * the user never enabled). Changing the method or the secret verifies the
 * current one first. The gate itself renders only these four methods.
 *
 * The hidden-folder lock (PasswordPrompt / hiddenPw* / useHiddenAccess) is
 * a SEPARATE feature and is untouched.
 */
const LOCK_TIMEOUT_OPTIONS: readonly SegmentOption<number>[] = [
  { value: 0, label: strings.lockImmediately },
  { value: 30, label: strings.lock30 },
  { value: 60, label: strings.lock1m },
  { value: 300, label: strings.lock5m },
];

const LOCK_METHOD_OPTIONS: readonly SegmentOption<LockMethodId>[] = [
  { value: 'pin', label: strings.lockMethodPin },
  { value: 'password', label: strings.lockMethodPassword },
  { value: 'pattern', label: strings.lockMethodPattern },
  { value: 'biometric', label: strings.lockMethodBiometric },
];

/** Which sheet is open, and for what. */
type SheetState =
  | { kind: 'pin'; mode: PinPadMode }
  | { kind: 'password'; mode: PasswordSheetMode }
  | { kind: 'pattern'; mode: PatternSheetMode }
  | null;

/** What a successful 'verify' sheet should do next. */
type AfterVerify =
  | { action: 'disable' }
  | { action: 'switch'; method: LockMethodId }
  | { action: 'biometricOff' }
  | null;

export function PrivacyGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  const { openHidden, prompt: hiddenPrompt } = useHiddenAccess();

  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const appLockMethod = useSettingsStore((s) => s.appLockMethod);
  const appLockBiometricAlso = useSettingsStore((s) => s.appLockBiometricAlso);
  const lockTimeoutSec = useSettingsStore((s) => s.lockTimeoutSec);
  const hiddenFolderVisible = useSettingsStore((s) => s.hiddenFolderVisible);
  const hiddenPwHash = useSettingsStore((s) => s.hiddenPwHash);
  const hiddenBiometricUnlock = useSettingsStore((s) => s.hiddenBiometricUnlock);
  const blockScreenshots = useSettingsStore((s) => s.blockScreenshots);

  const setLockTimeoutSec = useSettingsStore((s) => s.setLockTimeoutSec);
  const setHiddenFolderVisible = useSettingsStore((s) => s.setHiddenFolderVisible);
  const setHiddenBiometricUnlock = useSettingsStore((s) => s.setHiddenBiometricUnlock);
  const setBlockScreenshots = useSettingsStore((s) => s.setBlockScreenshots);

  const vaultImages = useVaultStore((s) => s.images);
  const refreshVault = useVaultStore((s) => s.refresh);
  const [migrating, setMigrating] = useState<{ done: number; total: number } | null>(null);

  // Live biometric hardware availability (drives which options are offered).
  const [bioAvailable, setBioAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    void isBiometricAvailable().then((available) => {
      if (alive) {
        setBioAvailable(available);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const [pwMode, setPwMode] = useState<PasswordPromptMode | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  /** A secret-method SETUP in progress (drives offerBiometric + the enable). */
  const [setupMethod, setSetupMethod] = useState<LockMethodId | null>(null);
  /** A completed 'verify' sheet's follow-up. */
  const [afterVerify, setAfterVerify] = useState<AfterVerify>(null);

  const plainVaultCount =
    vaultImages.filter((e) => !e.encrypted).length;
  const totalVaultCount = vaultImages.length;

  // ── method picker: the ONLY way the lock is configured ───────────────────
  const openSheetFor = useCallback(
    (method: LockMethodId, mode: 'set' | 'change' | 'verify') => {
      // L-03 — explicit branches, NO catch-all `else`: an unexpected value
      // used to fall through into PatternSheet, which is exactly how a
      // «الضغط على رمز يفتح شاشة النقش» report can be TRUE on an older APK.
      if (method === 'pin') {
        setSheet({ kind: 'pin', mode });
      } else if (method === 'password') {
        setSheet({ kind: 'password', mode });
      } else if (method === 'pattern') {
        setSheet({ kind: 'pattern', mode });
      } else {
        // biometric carries no secret sheet — nothing to open.
        return;
      }
      // L-03 — temporary field diagnostic (bounded error log): settles any
      // «the wrong sheet opened on the installed build» report for good.
      void appendErrorLog({
        message: `[appLock] openSheet: ${method}:${mode} (enabled=${
          useSettingsStore.getState().appLockEnabled
        }, active=${useSettingsStore.getState().appLockMethod ?? 'none'})`,
      });
    },
    [],
  );

  /** Fresh activation (lock currently off): set the secret → biometric? → on. */
  const beginSetup = useCallback(
    (method: LockMethodId) => {
      if (method === 'biometric') {
        // No secret to set: ONE biometric proof that it works, then on.
        void (async () => {
          const ok = await authenticateUser(strings.lockBiometricVerifyPrompt, strings.cancel, {
            disableDeviceFallback: false,
          });
          if (!ok) {
            return;
          }
          await useSettingsStore.getState().enableAppLock('biometric', false);
          useLockStore.getState().setLocked(false);
          showToast(strings.lockEnabledToast);
        })();
        return;
      }
      setSetupMethod(method);
      setAfterVerify(null);
      openSheetFor(method, 'set');
    },
    [openSheetFor, showToast],
  );

  /** The picker tap: activation, method switch (verify first), or change. */
  const chooseMethod = (method: LockMethodId) => {
    if (!appLockEnabled || appLockMethod == null) {
      beginSetup(method);
      return;
    }
    if (method === appLockMethod) {
      // Re-picking the active method = change its secret.
      if (method !== 'biometric') {
        setSetupMethod(null);
        setAfterVerify(null);
        openSheetFor(method, 'change');
      }
      return;
    }
    // Switching methods: verify the CURRENT method first (its own sheet),
    // then run the new method's setup.
    // L-03 — the verify-first step is BY DESIGN, but the sheet's generic
    // title («ارسم النقش لفتح التطبيق») read like the wrong screen opened;
    // say what is happening, and leave the diagnostic trail.
    void appendErrorLog({
      message: `[appLock] chooseMethod: switch to ${method} — verifying ${appLockMethod} first`,
    });
    if (appLockMethod === 'biometric') {
      // v7.0.0 — the active method is the FINGERPRINT: it has no secret sheet
      // (openSheetFor returns for it), so the old path only showed the hint
      // toast and changed nothing. Prove the fingerprint, then run the new
      // method's setup — same follow-up as the secret-sheet switch.
      setSetupMethod(null);
      setAfterVerify(null);
      void (async () => {
        const ok = await authenticateUser(strings.lockConfirmChange, strings.cancel, {
          disableDeviceFallback: false,
        });
        if (!ok) {
          return;
        }
        setSetupMethod(method);
        setTimeout(() => openSheetFor(method, 'set'), 120);
      })();
      return;
    }
    showToast(strings.lockSwitchVerifyHint);
    setSetupMethod(null);
    setAfterVerify({ action: 'switch', method });
    openSheetFor(appLockMethod, 'verify');
  };

  /** A secret sheet finished. Route by what it was doing. */
  const onSecretSheetDone = (result: SecretSheetResult) => {
    const finished = sheet;
    const finishedSetup = setupMethod;
    const followUp = afterVerify;
    setSheet(null);
    setSetupMethod(null);
    setAfterVerify(null);
    if (!result.ok) {
      return;
    }
    void (async () => {
      // A verify sheet: run its follow-up (disable / switch / companion off).
      if (finished && finished.mode === 'verify') {
        if (followUp?.action === 'disable') {
          await useSettingsStore.getState().disableAppLock();
          useLockStore.getState().setLocked(false);
          showToast(strings.lockDisabledToast);
        } else if (followUp?.action === 'biometricOff') {
          await useSettingsStore.getState().setAppLockBiometricAlso(false);
          showToast(strings.lockBiometricRemovedToast);
        } else if (followUp?.action === 'switch') {
          // The current method just checked out → set up the new one.
          if (followUp.method === 'biometric') {
            const ok = await authenticateUser(
              strings.lockBiometricVerifyPrompt,
              strings.cancel,
              { disableDeviceFallback: false },
            );
            if (ok) {
              await useSettingsStore.getState().enableAppLock('biometric', false);
              showToast(strings.lockMethodChangedToast);
            }
          } else {
            // L-03 — one frame apart: React 18 batches the close of the
            // first Modal and the open of the second into one commit, which
            // could freeze the second sheet on Android (two Dialog windows
            // swapping in the same frame). 120ms is imperceptible.
            setSetupMethod(followUp.method);
            setTimeout(() => openSheetFor(followUp.method, 'set'), 120);
          }
        }
        return;
      }
      // A set/change sheet for a method: the secret is saved (and the sheet
      // already ran the biometric proof when the user asked for it).
      if (finishedSetup != null && finished) {
        const wasFreshActivation = !appLockEnabled;
        if (wasFreshActivation) {
          await useSettingsStore.getState().enableAppLock(
            finishedSetup,
            result.biometricAlso === true,
          );
          useLockStore.getState().setLocked(false);
          showToast(
            result.biometricAlso === true
              ? strings.lockBiometricAddedToast
              : strings.lockEnabledToast,
          );
        } else if (finishedSetup !== appLockMethod) {
          // Method switch completed: record the new method (+ companion).
          await useSettingsStore.getState().enableAppLock(
            finishedSetup,
            result.biometricAlso === true,
          );
          showToast(strings.lockMethodChangedToast);
        } else {
          showToast(
            result.biometricAlso === true
              ? strings.lockBiometricAddedToast
              : strings.lockSecretChangedToast,
          );
        }
        return;
      }
      if (finished && finished.mode === 'change') {
        showToast(strings.lockSecretChangedToast);
      }
    })();
  };

  /** Disable the lock: verify the PRIMARY method first (never a biometric
   *  the user did not enable; method=biometric proves with the fingerprint). */
  const requestDisable = () => {
    if (appLockMethod == null) {
      return;
    }
    if (appLockMethod === 'biometric') {
      void (async () => {
        const ok = await authenticateUser(strings.lockConfirmChange, strings.cancel, {
          disableDeviceFallback: false,
        });
        if (!ok) {
          return;
        }
        await useSettingsStore.getState().disableAppLock();
        useLockStore.getState().setLocked(false);
        showToast(strings.lockDisabledToast);
      })();
      return;
    }
    setSetupMethod(null);
    setAfterVerify({ action: 'disable' });
    openSheetFor(appLockMethod, 'verify');
  };

  /** «تغيير السر»: the sheet itself verifies the current secret first. */
  const requestChangeSecret = () => {
    if (appLockMethod == null || appLockMethod === 'biometric') {
      return;
    }
    setSetupMethod(null);
    setAfterVerify(null);
    openSheetFor(appLockMethod, 'change');
  };

  /** L-06 — closing a sheet mid-setup must not leave a DANGLING secret in
   *  SQLite: the sheet saves the secret as soon as it is confirmed, BEFORE
   *  the optional biometric step. A cancelled fresh activation (lock still
   *  off) wipes every secret; a cancelled method switch wipes all but the
   *  ACTIVE method's. A plain 'change' flow (setupMethod == null) keeps its
   *  secret — cancelling a change must never wipe the current one. */
  const closeSecretSheet = useCallback(() => {
    const wasSettingUp = setupMethod != null;
    setSheet(null);
    setSetupMethod(null);
    setAfterVerify(null);
    if (wasSettingUp) {
      void useSettingsStore.getState().purgeInactiveAppLockSecrets();
    }
  }, [setupMethod]);

  /** The companion toggle: ON needs one biometric proof; OFF needs the
   *  primary secret (weakening a security setting requires proof). */
  const toggleBiometricAlso = (next: boolean) => {
    if (!next) {
      if (appLockMethod == null || appLockMethod === 'biometric') {
        return;
      }
      setSetupMethod(null);
      setAfterVerify({ action: 'biometricOff' });
      openSheetFor(appLockMethod, 'verify');
      return;
    }
    void (async () => {
      const ok = await authenticateUser(strings.lockBiometricVerifyPrompt, strings.cancel, {
        disableDeviceFallback: true,
      });
      if (ok) {
        await useSettingsStore.getState().setAppLockBiometricAlso(true);
        showToast(strings.lockBiometricAddedToast);
      }
    })();
  };

  // v4.2 — manual "seal everything now" action (the vault screens also
  // auto-migrate on focus; this is the settings-side shortcut + status).
  const runMigration = async () => {
    if (migrating || plainVaultCount === 0) {
      return;
    }
    setMigrating({ done: 0, total: plainVaultCount });
    let encrypted = 0;
    let failed = 0;
    const r = await migrateVaultToEncrypted('images', (done, total) =>
      setMigrating({ done, total }),
    );
    encrypted += r.encrypted;
    failed += r.failed;
    setMigrating(null);
    refreshVault('images');
    if (encrypted > 0) {
      showToast(strings.vaultEncryptionDoneToast.replace('%1', String(encrypted)));
    }
    if (failed > 0) {
      showToast(strings.vaultEncryptionFailedToast.replace('%1', String(failed)));
    }
  };

  // Disabled → no highlight; the picker only highlights an ACTIVE method.
  const methodPickerValue = appLockEnabled
    ? (appLockMethod ?? 'pin')
    : ('' as LockMethodId);
  const showCompanionToggle =
    appLockEnabled &&
    appLockMethod != null &&
    canAddBiometric(appLockMethod, bioAvailable);

  return (
    <>
      <SettingsSection title={strings.privacySecurity}>
        {/* The METHOD picker: the lock's single entry point. Picking a
            method runs the full activation sequence (secret + confirm +
            optional biometric proof + enable). */}
        <SettingRow
          icon="lock-closed-outline"
          tint={tints.green}
          label={strings.lockMethodSetting}
          variant="info"
          last
        />
        <SegmentedControl
          columns={2}
          options={LOCK_METHOD_OPTIONS}
          selected={methodPickerValue}
          onSelect={(m) => chooseMethod(m as LockMethodId)}
        />

        {/* A-27 — the forgotten-secret warning: while a secret method is
            being set up, and afterwards whenever the lock relies on a
            secret with NO biometric companion, say plainly that a forgotten
            secret is unrecoverable (allowBackup=false — reinstall loses
            everything). */}
        {setupMethod != null ||
        (appLockEnabled &&
          appLockMethod != null &&
          appLockMethod !== 'biometric' &&
          !appLockBiometricAlso) ? (
          <SettingRow
            icon="warning-outline"
            tint={tints.amber}
            label={strings.lockNoRecoveryWarning}
            variant="info"
          />
        ) : null}

        {/* The biometric companion: only for the legal combos (a secret
            method on a device with an enrolled biometric). */}
        {showCompanionToggle ? (
          <SettingRow
            icon="finger-print-outline"
            tint={tints.green}
            label={strings.lockAddBiometric}
            variant="switch"
            value={appLockBiometricAlso}
            onValueChange={(next) => toggleBiometricAlso(next)}
          />
        ) : null}

        {appLockEnabled && appLockMethod != null && appLockMethod !== 'biometric' ? (
          <SettingRow
            icon="key-outline"
            tint={tints.violet}
            label={strings.lockChangeSecret}
            variant="action"
            onPress={requestChangeSecret}
          />
        ) : null}

        {appLockEnabled ? (
          <SettingRow icon="timer-outline" label={strings.lockTimeout} variant="info" tint={tints.violet} />
        ) : null}
        {appLockEnabled ? (
          <SegmentedControl
            /* v6.8 — 2×2 grid: four timeout options in ONE line left each
               button a cramped touch target; two rows give every option a
               comfortable 44dp+ target. */
            columns={2}
            options={LOCK_TIMEOUT_OPTIONS}
            selected={lockTimeoutSec}
            onSelect={(sec) => void setLockTimeoutSec(sec as 0 | 30 | 60 | 300)}
          />
        ) : null}

        {appLockEnabled ? (
          <SettingRow
            icon="close-circle-outline"
            tint={tints.red}
            label={strings.lockDisable}
            variant="action"
            onPress={requestDisable}
            last
          />
        ) : null}

        <SettingRow
          icon="eye-off"
          tint={tints.amber}
          label={strings.showHiddenInFolders}
          variant="switch"
          value={hiddenFolderVisible}
          onValueChange={(next) => void setHiddenFolderVisible(next)}
        />
        <SettingRow
          icon="lock-closed"
          tint={tints.violet}
          label={strings.openHiddenFolder}
          variant="action"
          onPress={openHidden}
        />
        {hiddenPwHash == null ? (
          <SettingRow
            icon="key-outline"
            tint={tints.cyan}
            label={strings.setPassword}
            variant="action"
            onPress={() => setPwMode('set')}
            last
          />
        ) : (
          <SettingRow
            icon="key-outline"
            tint={tints.cyan}
            label={strings.hiddenPassword}
            variant="action"
            onPress={() => setPwMode('change')}
            last
          />
        )}
        {hiddenPwHash != null ? (
          <SettingRow
            icon="close-circle-outline"
            tint={tints.red}
            label={strings.removePassword}
            variant="danger"
            onPress={() => setPwMode('remove')}
          />
        ) : null}
        {hiddenPwHash != null ? (
          <SettingRow
            icon="finger-print-outline"
            tint={tints.green}
            label={strings.hiddenBiometric}
            variant="switch"
            value={hiddenBiometricUnlock}
            onValueChange={(next) => void setHiddenBiometricUnlock(next)}
            last
          />
        ) : null}
      </SettingsSection>

      {/* v4.2 — SUPER SECURITY: FLAG_SECURE + at-rest vault encryption +
          backup isolation status. */}
      <SettingsSection title={strings.superSecuritySection}>
        <SettingRow
          icon="aperture-outline"
          tint={tints.pink}
          label={strings.blockScreenshots}
          variant="switch"
          value={blockScreenshots}
          onValueChange={(next) => void setBlockScreenshots(next)}
          matchHintHeight
        />
        <SettingRow
          icon="cloud-offline-outline"
          tint={tints.blue}
          label={strings.backupProtection}
          // v6.10.2 (S-10) — the WHY: «معطّل» alone read as a broken toggle.
          hint={strings.backupProtectionHint}
          variant="info"
        />
        {/* H-03 (تقرير المرحلة 6) — DESIGN DECISION, documented: the report
            offered (a) chunked AES-GCM for hidden-folder VIDEOS + >50 MB
            files, or (b) an honest settings text. (b) was taken as the
            safer+clearer option: (a) needs expo-video to play from a
            DECRYPTED TEMP FILE (plaintext on disk for every playback — a
            WORSE at-rest exposure than today's sandboxed video), a new
            streaming on-disk format, and a migration of every existing
            entry — none of which can be device-validated under the
            project's no-build rule. The row now states exactly what is
            encrypted (photos/files ≤ 50 MB) and how videos are protected
            (app-sandbox isolation + allowBackup=false). */}
        {totalVaultCount === 0 || plainVaultCount === 0 ? (
          <SettingRow
            icon="lock-closed-outline"
            tint={tints.violet}
            label={strings.vaultEncryption}
            hint={strings.vaultEncryptionAllDone}
            variant="info"
            last
          />
        ) : (
          <SettingRow
            icon="lock-closed-outline"
            tint={tints.violet}
            label={strings.vaultEncryption}
            hint={
              migrating
                ? strings.vaultEncryptionMigrating
                    .replace('%1', String(migrating.done))
                    .replace('%2', String(migrating.total))
                : strings.vaultEncryptionStatus
                    .replace('%1', String(totalVaultCount - plainVaultCount))
                    .replace('%2', String(totalVaultCount))
                    .replace('%3', String(plainVaultCount))
            }
            variant="action"
            onPress={() => void runMigration()}
            last
          />
        )}
      </SettingsSection>

      {/* Hidden-folder password flows (set / change / remove). */}
      <PasswordPrompt
        visible={pwMode != null}
        mode={pwMode ?? 'set'}
        onClose={() => setPwMode(null)}
        onDone={(ok) => {
          const done = pwMode ?? 'set';
          setPwMode(null);
          if (ok) {
            showToast(
              done === 'change'
                ? strings.hiddenPwChangedToast
                : done === 'remove'
                  ? strings.hiddenPwRemovedToast
                  : strings.hiddenPwSetToast,
            );
          }
        }}
      />

      {/* v6.9 — the app-lock secret sheets. The key forces a FRESH instance
          per flow (rule-clean reset); offerBiometric rides the ACTIVATION
          flows only (set while the lock is off / switching methods). */}
      {sheet?.kind === 'pin' ? (
        <PinPadSheet
          key={`pin-${sheet.mode}`}
          visible
          mode={sheet.mode}
          offerBiometric={sheet.mode === 'set' && bioAvailable}
          onClose={closeSecretSheet}
          onDone={onSecretSheetDone}
        />
      ) : null}
      {sheet?.kind === 'password' ? (
        <PasswordSheet
          key={`pw-${sheet.mode}`}
          visible
          mode={sheet.mode}
          offerBiometric={sheet.mode === 'set' && bioAvailable}
          onClose={closeSecretSheet}
          onDone={onSecretSheetDone}
        />
      ) : null}
      {sheet?.kind === 'pattern' ? (
        <PatternSheet
          key={`pattern-${sheet.mode}`}
          visible
          mode={sheet.mode}
          offerBiometric={sheet.mode === 'set' && bioAvailable}
          onClose={closeSecretSheet}
          onDone={onSecretSheetDone}
        />
      ) : null}

      <DecoyPinSection />

      <AppIconSection />

      <FacadeKeySection />

      {/* Hidden-folder gate prompt (open via useHiddenAccess). */}
      {hiddenPrompt}
    </>
  );
}

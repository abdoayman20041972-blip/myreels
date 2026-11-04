import { useState } from 'react';
import { useSettingsStore } from '@/state/settingsStore';
import { useLockStore } from '@/state/lockStore';
import { useUiStore } from '@/state/uiStore';
import { useVaultStore } from '@/state/vaultStore';
import { migrateVaultToEncrypted } from '@/services/vaultCrypto';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import {
  PasswordPrompt,
  type PasswordPromptMode,
} from '@/features/security/PasswordPrompt';
import { useHiddenAccess } from '@/features/security/useHiddenAccess';
import { isBiometricAvailable, authenticateUser } from '@/services/appLock';
import { strings } from '@/ui/strings.ar';

/**
 * v3.0 — settings sub-page body: الخصوصية والأمان (app lock + timeout,
 * hidden folder, password flows, biometric unlock).
 *
 * The fingerprint is requested ONLY here at the moment the user flips the
 * app-lock switch itself (a security setting change needs proof) — never for
 * moves/deletes; entry prompts stay in AppLockGate / useHiddenAccess.
 */
const LOCK_TIMEOUT_OPTIONS: readonly SegmentOption<number>[] = [
  { value: 0, label: strings.lockImmediately },
  { value: 30, label: strings.lock30 },
  { value: 60, label: strings.lock1m },
  { value: 300, label: strings.lock5m },
];

export function PrivacyGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  const { openHidden, prompt: hiddenPrompt } = useHiddenAccess();

  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const lockTimeoutSec = useSettingsStore((s) => s.lockTimeoutSec);
  const hiddenFolderVisible = useSettingsStore((s) => s.hiddenFolderVisible);
  const hiddenPwHash = useSettingsStore((s) => s.hiddenPwHash);
  const hiddenBiometricUnlock = useSettingsStore((s) => s.hiddenBiometricUnlock);
  const blockScreenshots = useSettingsStore((s) => s.blockScreenshots);

  const setAppLockEnabled = useSettingsStore((s) => s.setAppLockEnabled);
  const setLockTimeoutSec = useSettingsStore((s) => s.setLockTimeoutSec);
  const setHiddenFolderVisible = useSettingsStore((s) => s.setHiddenFolderVisible);
  const setHiddenBiometricUnlock = useSettingsStore((s) => s.setHiddenBiometricUnlock);
  const setBlockScreenshots = useSettingsStore((s) => s.setBlockScreenshots);

  const vaultImages = useVaultStore((s) => s.images);
  const vaultFiles = useVaultStore((s) => s.files);
  const refreshVault = useVaultStore((s) => s.refresh);
  const [migrating, setMigrating] = useState<{ done: number; total: number } | null>(null);

  const [pwMode, setPwMode] = useState<PasswordPromptMode | null>(null);

  const plainVaultCount =
    vaultImages.filter((e) => !e.encrypted).length + vaultFiles.filter((e) => !e.encrypted).length;
  const totalVaultCount = vaultImages.length + vaultFiles.length;

  // v4.2 — manual "seal everything now" action (the vault screens also
  // auto-migrate on focus; this is the settings-side shortcut + status).
  const runMigration = async () => {
    if (migrating || plainVaultCount === 0) {
      return;
    }
    setMigrating({ done: 0, total: plainVaultCount });
    let encrypted = 0;
    let failed = 0;
    for (const kind of ['images', 'files'] as const) {
      const r = await migrateVaultToEncrypted(kind, (done, total) =>
        setMigrating({ done, total }),
      );
      encrypted += r.encrypted;
      failed += r.failed;
    }
    setMigrating(null);
    refreshVault('images');
    refreshVault('files');
    if (encrypted > 0) {
      showToast(strings.vaultEncryptionDoneToast.replace('%1', String(encrypted)));
    }
    if (failed > 0) {
      showToast(strings.vaultEncryptionFailedToast.replace('%1', String(failed)));
    }
  };

  // ── App lock toggle: enabling/disabling both require a biometric proof. ──
  const toggleAppLock = async (next: boolean) => {
    if (next) {
      const available = await isBiometricAvailable();
      if (!available) {
        showToast(strings.lockNotAvailable);
        return;
      }
      const ok = await authenticateUser(strings.lockPrompt, strings.cancel);
      if (ok) {
        await setAppLockEnabled(true);
      }
    } else {
      const ok = await authenticateUser(strings.lockConfirmChange, strings.cancel);
      if (ok) {
        await setAppLockEnabled(false);
        useLockStore.getState().setLocked(false);
      }
    }
  };

  return (
    <>
      <SettingsSection title={strings.privacySecurity}>
        <SettingRow
          icon="lock-closed-outline"
          label={strings.appLock}
          hint={strings.appLockHint}
          variant="switch"
          value={appLockEnabled}
          onValueChange={(next) => void toggleAppLock(next)}
        />
        {appLockEnabled ? (
          <SettingRow icon="timer-outline" label={strings.lockTimeout} variant="info" last />
        ) : null}
        {appLockEnabled ? (
          <SegmentedControl
            options={LOCK_TIMEOUT_OPTIONS}
            selected={lockTimeoutSec}
            onSelect={(sec) => void setLockTimeoutSec(sec as 0 | 30 | 60 | 300)}
          />
        ) : null}
        <SettingRow
          icon="eye-off"
          label={strings.showHiddenInFolders}
          hint={strings.hiddenNote}
          variant="switch"
          value={hiddenFolderVisible}
          onValueChange={(next) => void setHiddenFolderVisible(next)}
        />
        <SettingRow
          icon="lock-closed"
          label={strings.openHiddenFolder}
          variant="action"
          onPress={openHidden}
        />
        {hiddenPwHash == null ? (
          <SettingRow
            icon="key-outline"
            label={strings.setPassword}
            variant="action"
            onPress={() => setPwMode('set')}
            last
          />
        ) : (
          <SettingRow
            icon="key-outline"
            label={strings.hiddenPassword}
            variant="action"
            onPress={() => setPwMode('change')}
            last
          />
        )}
        {hiddenPwHash != null ? (
          <SettingRow
            icon="close-circle-outline"
            label={strings.removePassword}
            variant="danger"
            onPress={() => setPwMode('remove')}
          />
        ) : null}
        {hiddenPwHash != null ? (
          <SettingRow
            icon="finger-print-outline"
            label={strings.hiddenBiometric}
            hint={strings.hiddenBiometricHint}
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
          label={strings.blockScreenshots}
          hint={strings.blockScreenshotsHint}
          variant="switch"
          value={blockScreenshots}
          onValueChange={(next) => void setBlockScreenshots(next)}
        />
        <SettingRow
          icon="cloud-offline-outline"
          label={strings.backupProtection}
          hint={strings.backupProtectionHint}
          variant="info"
        />
        {totalVaultCount === 0 || plainVaultCount === 0 ? (
          <SettingRow
            icon="lock-closed-outline"
            label={strings.vaultEncryption}
            hint={strings.vaultEncryptionAllDone}
            variant="info"
            last
          />
        ) : (
          <SettingRow
            icon="lock-closed-outline"
            label={strings.vaultEncryption}
            hint={
              migrating
                ? strings.vaultEncryptionMigrating
                    .replace('%1', String(migrating.done))
                    .replace('%2', String(migrating.total))
                : `${strings.vaultEncryptionStatus
                    .replace('%1', String(totalVaultCount - plainVaultCount))
                    .replace('%2', String(totalVaultCount))
                    .replace('%3', String(plainVaultCount))} — ${strings.vaultEncryptionOversizeNote}`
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
          setPwMode(null);
          if (ok) {
            showToast(strings.confirm);
          }
        }}
      />
      {/* Hidden-folder gate prompt (open via useHiddenAccess). */}
      {hiddenPrompt}
    </>
  );
}

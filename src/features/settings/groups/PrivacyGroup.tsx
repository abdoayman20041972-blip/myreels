import { useState } from 'react';
import { useSettingsStore } from '@/state/settingsStore';
import { useLockStore } from '@/state/lockStore';
import { useUiStore } from '@/state/uiStore';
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

  const setAppLockEnabled = useSettingsStore((s) => s.setAppLockEnabled);
  const setLockTimeoutSec = useSettingsStore((s) => s.setLockTimeoutSec);
  const setHiddenFolderVisible = useSettingsStore((s) => s.setHiddenFolderVisible);
  const setHiddenBiometricUnlock = useSettingsStore((s) => s.setHiddenBiometricUnlock);

  const [pwMode, setPwMode] = useState<PasswordPromptMode | null>(null);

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

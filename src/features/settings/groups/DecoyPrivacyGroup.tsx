import { useCallback, useEffect, useState } from 'react';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { AppIconSection } from '@/features/settings/AppIconSection';
import { FacadeKeySection } from '@/features/settings/FacadeKeySection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { PinPadSheet } from '@/features/security/PinPadSheet';
import { PasswordSheet } from '@/features/security/PasswordSheet';
import { PatternSheet } from '@/features/security/PatternSheet';
import { getDecoyKind } from '@/services/decoyPin';
import { isBiometricAvailable } from '@/services/appLock';
import { canAddBiometric, type LockMethodId } from '@/domain/lockMethods';
import type { DecoyKind } from '@/domain/decoy';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * Privacy & security INSIDE a decoy session. It looks like the real page
 * (method picker, biometric companion, change secret, timeout, screenshots)
 * but is wired ONLY to the decoy secret:
 *  - the lock method shown is the decoy's own kind (getDecoyKind);
 *  - «تغيير السر» runs the sheets with target 'decoy-self': the current
 *    secret is checked against the decoy row, the new one saved to the decoy
 *    row, never touching the real secret or the real lockout counter;
 *  - the biometric companion switch is session-local (the real one is not
 *    changeable from here);
 *  - no hidden-folder, decoy-management, disable-lock or vault rows.
 *  - 8.1.2 — the entry-key section IS rendered, like the real page: leaving it
 *    out made this page visibly different from the real one.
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

export function DecoyPrivacyGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  const lockTimeoutSec = useSettingsStore((s) => s.lockTimeoutSec);
  const setLockTimeoutSec = useSettingsStore((s) => s.setLockTimeoutSec);
  const blockScreenshots = useSettingsStore((s) => s.blockScreenshots);
  const setBlockScreenshots = useSettingsStore((s) => s.setBlockScreenshots);
  const realBioAlso = useSettingsStore((s) => s.appLockBiometricAlso);

  const [kind, setKind] = useState<DecoyKind | null>(null);
  const [sheet, setSheet] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  // Session-local: starts like the real flag, never written back.
  const [bioAlso, setBioAlso] = useState(realBioAlso);

  useEffect(() => {
    let alive = true;
    void getDecoyKind().then((k) => alive && setKind(k));
    void isBiometricAvailable().then((a) => alive && setBioAvailable(a));
    return () => {
      alive = false;
    };
  }, []);

  const closeSheet = useCallback(() => setSheet(false), []);
  const onDone = useCallback(
    (result: { ok: boolean }) => {
      setSheet(false);
      if (result.ok) {
        showToast(strings.lockSecretChangedToast);
      }
    },
    [showToast],
  );

  const showCompanion = kind != null && canAddBiometric(kind, bioAvailable);

  return (
    <>
      <SettingsSection title={strings.privacySecurity}>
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
          selected={(kind ?? '') as LockMethodId}
          onSelect={(m) => {
            if (m === kind) {
              setSheet(true);
            } else {
              showToast(strings.decoyMethodUnavailable);
            }
          }}
        />
        {kind != null && !bioAlso ? (
          <SettingRow
            icon="warning-outline"
            tint={tints.amber}
            label={strings.lockNoRecoveryWarning}
            variant="info"
          />
        ) : null}
        {showCompanion ? (
          <SettingRow
            icon="finger-print-outline"
            tint={tints.green}
            label={strings.lockAddBiometric}
            variant="switch"
            value={bioAlso}
            onValueChange={(next) => {
              setBioAlso(next);
              showToast(next ? strings.lockBiometricAddedToast : strings.lockBiometricRemovedToast);
            }}
          />
        ) : null}
        {kind != null ? (
          <SettingRow
            icon="key-outline"
            tint={tints.violet}
            label={strings.lockChangeSecret}
            variant="action"
            onPress={() => setSheet(true)}
          />
        ) : null}
        <SettingRow icon="timer-outline" label={strings.lockTimeout} variant="info" tint={tints.violet} />
        <SegmentedControl
          columns={2}
          options={LOCK_TIMEOUT_OPTIONS}
          selected={lockTimeoutSec}
          onSelect={(sec) => void setLockTimeoutSec(sec as 0 | 30 | 60 | 300)}
        />
      </SettingsSection>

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
          hint={strings.backupProtectionHint}
          variant="info"
          last
        />
      </SettingsSection>

      {sheet && kind === 'pin' ? (
        <PinPadSheet key="dpin" visible mode="change" target="decoy-self" onClose={closeSheet} onDone={onDone} />
      ) : null}
      {sheet && kind === 'password' ? (
        <PasswordSheet key="dpw" visible mode="change" target="decoy-self" onClose={closeSheet} onDone={onDone} />
      ) : null}
      {sheet && kind === 'pattern' ? (
        <PatternSheet key="dpat" visible mode="change" target="decoy-self" onClose={closeSheet} onDone={onDone} />
      ) : null}

      <AppIconSection />

      <FacadeKeySection />
    </>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { PinPadSheet } from '@/features/security/PinPadSheet';
import { PasswordSheet } from '@/features/security/PasswordSheet';
import { PatternSheet } from '@/features/security/PatternSheet';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { clearDecoyPin, getDecoyKind } from '@/services/decoyPin';
import { asDecoyKind } from '@/domain/decoy';
import { appAlert } from '@/ui/appDialog';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, spacing, tints } from '@/ui/theme';

/** Prompt 5: set / change / remove the decoy PIN. Real sessions + PIN lock only. */
export function DecoyPinSection(): React.JSX.Element | null {
  const enabled = useSettingsStore((s) => s.appLockEnabled);
  const method = useSettingsStore((s) => s.appLockMethod);
  const showToast = useUiStore((s) => s.showToast);
  const [configured, setConfigured] = useState(false);
  const kind = asDecoyKind(method);
  const [sheet, setSheet] = useState(false);
  // Setting, changing or removing the decoy first proves the REAL secret
  // (the same verify sheets as disabling the lock; shared lockout counter).
  const [gate, setGate] = useState<'set' | 'remove' | null>(null);

  const refresh = useCallback(() => {
    // a decoy only counts when it belongs to the CURRENT lock method
    void getDecoyKind().then((k) => setConfigured(k != null && k === kind));
  }, [kind]);
  useEffect(refresh, [refresh]);

  if (!enabled || kind == null) {
    return null;
  }

  const runRemove = (): void => {
    appAlert(strings.decoyRemoveTitle, strings.decoyRemoveBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.decoyRemove,
        style: 'destructive',
        onPress: () => {
          void clearDecoyPin().then(() => {
            setConfigured(false);
            showToast(strings.decoyRemoved);
          });
        },
      },
    ]);
  };

  const gateDone = (): void => {
    const next = gate;
    setGate(null);
    if (next === 'set') {
      setSheet(true);
    } else if (next === 'remove') {
      runRemove();
    }
  };
  const renderGate = (): React.JSX.Element => {
    const props = {
      visible: true,
      mode: 'verify' as const,
      onClose: () => setGate(null),
      onDone: gateDone,
    };
    if (kind === 'password') {
      return <PasswordSheet key="decoy-gate" {...props} />;
    }
    if (kind === 'pattern') {
      return <PatternSheet key="decoy-gate" {...props} />;
    }
    return <PinPadSheet key="decoy-gate" {...props} />;
  };

  const done = (): void => {
    setSheet(false);
    refresh();
    showToast(strings.decoySaved);
  };
  const renderSheet = (): React.JSX.Element =>
    kind === 'password' ? (
      <PasswordSheet
        key="decoy-set"
        visible
        mode="set"
        target="decoy"
        onClose={() => setSheet(false)}
        onDone={done}
      />
    ) : kind === 'pattern' ? (
      <PatternSheet
        key="decoy-set"
        visible
        mode="set"
        target="decoy"
        onClose={() => setSheet(false)}
        onDone={done}
      />
    ) : (
      <PinPadSheet
        key="decoy-set"
        visible
        mode="set"
        target="decoy"
        onClose={() => setSheet(false)}
        onDone={done}
      />
    );

  return (
    <>
      <SettingsSection title={strings.decoySection}>
        <SettingRow
          icon="eye-off-outline"
          tint={tints.violet}
          label={configured ? strings.decoyChange : strings.decoyAdd}
          variant="action"
          onPress={() => setGate('set')}
        />
        {configured ? (
          <SettingRow
            icon="trash-outline"
            tint={tints.red}
            label={strings.decoyRemove}
            variant="danger"
            onPress={() => setGate('remove')}
          />
        ) : null}
        <Text
          style={{
            color: colors.textSecondary,
            fontFamily: fonts.regular,
            fontSize: fontSizes.xs,
            padding: spacing.md,
          }}
        >
          {strings.decoyNote}
        </Text>
      </SettingsSection>
      {gate != null ? renderGate() : null}
      {sheet ? renderSheet() : null}
    </>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { authenticateUser } from '@/services/appLock';
import { hasCustomFacadeKey, resetFacadeKey, setFacadeKey } from '@/services/facadeKey';
import { facadeKeyShape } from '@/domain/facadeKeyRules';
import { useFacadeStore } from '@/state/facadeStore';
import { useUiStore } from '@/state/uiStore';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, spacing, tints } from '@/ui/theme';

function errorFor(r: string): string {
  switch (r) {
    case 'format':
      return strings.facadeKeyErrFormat;
    case 'length':
      return strings.facadeKeyErrLength;
    case 'pin-length':
      return strings.facadeKeyErrPin;
    case 'secret':
      return strings.facadeKeyErrSecret;
    default:
      return strings.facadeKeyErrSave;
  }
}

/** The facade entry key (default 123). Every change (save or restore) needs a
 *  FRESH fingerprint, with the device-PIN fallback off. */
export function FacadeKeySection(): React.JSX.Element | null {
  const facadeOn = useFacadeStore((s) => s.enabled);
  const showToast = useUiStore((s) => s.showToast);
  const [custom, setCustom] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void hasCustomFacadeKey().then(setCustom);
  }, []);

  const fingerprint = useCallback(async (): Promise<boolean> => {
    const ok = await authenticateUser(strings.facadeKeyPrompt, strings.cancel, {
      disableDeviceFallback: true,
    });
    if (!ok) {
      setMessage(strings.facadeKeyBioFailed);
    }
    return ok;
  }, []);

  const save = async (): Promise<void> => {
    if (busy) {
      return;
    }
    const shape = facadeKeyShape(draft);
    if (shape !== 'ok') {
      setMessage(errorFor(shape));
      return;
    }
    setBusy(true);
    try {
      if (!(await fingerprint())) {
        return;
      }
      const r = await setFacadeKey(draft);
      if (r !== 'ok') {
        setMessage(errorFor(r));
        return;
      }
      setCustom(true);
      setOpen(false);
      setDraft('');
      showToast(strings.facadeKeySavedToast);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (): Promise<void> => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      if (!(await fingerprint())) {
        return;
      }
      if (!(await resetFacadeKey())) {
        setMessage(strings.facadeKeyErrSave);
        return;
      }
      setCustom(false);
      setOpen(false);
      setDraft('');
      showToast(strings.facadeKeyResetToast);
    } finally {
      setBusy(false);
    }
  };

  if (!facadeOn) {
    return null;
  }
  return (
    <SettingsSection title={strings.facadeKeyTitle}>
      <SettingRow
        icon="key-outline"
        tint={tints.violet}
        label={strings.facadeKeyRowLabel}
        variant="action"
        valueText={custom ? strings.facadeKeyRowCustom : strings.facadeKeyRowDefault}
        onPress={() => {
          setDraft('');
          setMessage(null);
          setOpen(true);
        }}
        testID="facade-key-row"
        last
      />
      {/* 8.2.0 — inline: same keyboard/window mismatch as the other
          text-input sheets. */}
      <Sheet visible={open} onClose={() => setOpen(false)} keyboardLift inline>
        <View style={styles.wrap}>
          <SheetHandle />
          <Text style={styles.title}>{strings.facadeKeyTitle}</Text>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={(t) => {
              setDraft(t.replace(/[^0-9]/g, '').slice(0, 8));
              setMessage(null);
            }}
            placeholder={strings.facadeKeyPlaceholder}
            placeholderTextColor={colors.textSecondary}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={8}
            autoCorrect={false}
            testID="facade-key-input"
          />
          {message ? <Text style={styles.error}>{message}</Text> : null}
          <Pressable onPress={() => void save()} style={styles.btn} testID="facade-key-save">
            <Text style={styles.btnText}>{strings.facadeKeySave}</Text>
          </Pressable>
          {custom ? (
            <Pressable onPress={() => void restore()} style={styles.btn} testID="facade-key-reset">
              <Text style={styles.btnText}>{strings.facadeKeyReset}</Text>
            </Pressable>
          ) : null}
        </View>
      </Sheet>
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md, padding: spacing.lg },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.lg, textAlign: 'center' },
  input: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    textAlign: 'center',
  },
  error: { color: colors.danger, fontFamily: fonts.regular, fontSize: fontSizes.sm, textAlign: 'center' },
  btn: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  btnText: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.md },
});

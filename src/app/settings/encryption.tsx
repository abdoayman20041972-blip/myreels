import { useCallback, useEffect, useState } from 'react';
import { DecoyGuard } from '@/features/security/DecoyGuard';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { EncryptionStatusCard } from '@/features/security/EncryptionStatusCard';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { ENCRYPT_LIMIT_CHOICES_BYTES } from '@/domain/videoCrypto';
import { formatBytes } from '@/domain/spaceAnalyzer';
import {
  autoEncryptSweep,
  getAutoEncryptEnabled,
  getEncryptLimit,
  getHiddenEncryptEnabled,
  resumeHiddenEncryptQueue,
  setAutoEncryptEnabled,
  setEncryptLimit,
  setHiddenEncryptEnabled,
} from '@/services/videoEncryption';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/** Prompt 6: pick the auto-encryption size limit and run it now. */
function EncryptionBody() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUiStore((s) => s.showToast);
  const [limit, setLimit] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [hiddenEnc, setHiddenEnc] = useState(true);

  useEffect(() => {
    void getEncryptLimit().then(setLimit);
    void getAutoEncryptEnabled().then(setAuto);
    void getHiddenEncryptEnabled().then(setHiddenEnc);
  }, []);

  const pick = useCallback((bytes: number) => {
    setLimit(bytes);
    void setEncryptLimit(bytes);
  }, []);

  const toggleAuto = useCallback(() => {
    const next = !auto;
    setAuto(next);
    void setAutoEncryptEnabled(next);
  }, [auto]);

  const toggleHiddenEnc = useCallback(() => {
    const next = !hiddenEnc;
    setHiddenEnc(next);
    void setHiddenEncryptEnabled(next).then(() => {
      // Turning it back on finishes anything an interrupted pass left queued.
      if (next) {
        void resumeHiddenEncryptQueue();
      }
    });
  }, [hiddenEnc]);

  const runNow = useCallback(() => {
    if (busy) {
      return;
    }
    setBusy(true);
    void autoEncryptSweep()
      .then((r) => {
        showToast(
          r.encrypted > 0
            ? strings.encryptionDoneToast.replace('%1', String(r.encrypted))
            : r.noSpace
              ? strings.encryptionNoSpaceToast
              : r.failed > 0
                ? strings.encryptionFailedToast.replace('%1', String(r.failed))
                : r.skippedLarge > 0
                  ? strings.encryptionAllLargeToast.replace('%1', String(r.skippedLarge))
                  : r.alreadyEncrypted > 0
                    ? strings.encryptionAllDoneToast.replace('%1', String(r.alreadyEncrypted))
                    : strings.encryptionNothingToast,
        );
      })
      .finally(() => setBusy(false));
  }, [busy, showToast]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={strings.backToSettings}
        >
          <Icon name="chevron-forward" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{strings.encryptionTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <EncryptionStatusCard limit={limit} />
        {/* Full-review fix 5 — no export and allowBackup=false: uninstall,
            clear data or a new phone loses the vault; say it plainly. */}
        <View style={styles.card}>
          <Text style={styles.note}>{strings.vaultLossWarning}</Text>
        </View>
        <View style={styles.card}>
          <Pressable
            onPress={toggleAuto}
            style={styles.option}
            accessibilityRole="switch"
            accessibilityState={{ checked: auto }}
          >
            <Icon
              name={auto ? 'checkbox' : 'square-outline'}
              size={22}
              color={auto ? colors.encrypted : colors.textSecondary}
            />
            <Text style={styles.optionText}>{strings.encryptionAutoTitle}</Text>
          </Pressable>
          <Text style={styles.note}>
            {auto ? strings.encryptionAutoOn : strings.encryptionAutoOff}
          </Text>
        </View>
        {/* Encryption default change — newly hidden videos are encrypted by
            default (own setting; the boot sweep above stays opt-in so no
            existing media is migrated). Key loss loses them; said plainly. */}
        <View style={styles.card}>
          <Pressable
            onPress={toggleHiddenEnc}
            style={styles.option}
            accessibilityRole="switch"
            accessibilityState={{ checked: hiddenEnc }}
          >
            <Icon
              name={hiddenEnc ? 'checkbox' : 'square-outline'}
              size={22}
              color={hiddenEnc ? colors.encrypted : colors.textSecondary}
            />
            <Text style={styles.optionText}>{strings.hiddenEncryptToggleTitle}</Text>
          </Pressable>
          <Text style={styles.note}>
            {hiddenEnc ? strings.hiddenEncryptOn : strings.hiddenEncryptOff}
          </Text>
          <Text style={styles.note}>{strings.encryptionHiddenNote}</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.name}>{strings.encryptionLimitTitle}</Text>
          {ENCRYPT_LIMIT_CHOICES_BYTES.map((bytes) => (
            <Pressable
              key={bytes}
              onPress={() => pick(bytes)}
              style={styles.option}
              accessibilityRole="radio"
              accessibilityState={{ selected: limit === bytes }}
            >
              <Icon
                name={limit === bytes ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={limit === bytes ? colors.encrypted : colors.textSecondary}
              />
              <Text style={styles.optionText}>{formatBytes(bytes)}</Text>
            </Pressable>
          ))}
          <Text style={styles.note}>{strings.encryptionLimitNote}</Text>
          <Text style={styles.note}>{strings.encryptionOpenNote}</Text>
        </View>
        <Pressable
          onPress={runNow}
          disabled={busy}
          style={[styles.runBtn, busy && { opacity: 0.5 }]}
          accessibilityRole="button"
        >
          <Text style={styles.runText}>{strings.encryptionRunNow}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    includeFontPadding: false,
  },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
    ...softShadow,
  },
  name: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  optionText: { color: colors.text, fontFamily: fonts.regular, fontSize: fontSizes.md },
  note: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  runBtn: {
    backgroundColor: colors.text,
    borderRadius: radius.pill,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  runText: { color: colors.onInk, fontFamily: fonts.bold, fontSize: fontSizes.md },
});

/** Prompt 5: bulk encrypt/decrypt reads every row, so it does not exist in a decoy session. */
export default function EncryptionScreen() {
  return (
    <DecoyGuard>
      <EncryptionBody />
    </DecoyGuard>
  );
}

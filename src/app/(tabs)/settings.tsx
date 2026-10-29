import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useSettingsStore } from '@/state/settingsStore';
import { useLibraryStore } from '@/state/libraryStore';
import { syncLibrary } from '@/services/mediaSync';
import { openSystemSettings, readVideoPermission } from '@/services/permissions';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';
import { useUiStore } from '@/state/uiStore';

/**
 * Settings (plan 6.5): permission status + fix, rescan (last sync + counts),
 * reset watch history (confirm), about. No dangerous options.
 */
export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const permission = useSettingsStore((s) => s.permission);
  const lastSyncAt = useLibraryStore((s) => s.lastSyncAt);
  const videosCount = useLibraryStore((s) => s.videos.size);
  const [rescanning, setRescanning] = useState(false);
  const showToast = useUiStore((s) => s.showToast);
  const [aboutVersion, setAboutVersion] = useState('1.0.0');

  useEffect(() => {
    const v = Constants.expoConfig?.version ?? '1.0.0';
    setAboutVersion(v);
  }, []);

  const permissionLabel = !permission
    ? strings.preparing
    : permission.granted
      ? permission.limited
        ? strings.permissionLimited
        : strings.permissionGranted
      : strings.permissionDenied;

  const rescan = async () => {
    setRescanning(true);
    const outcome = await syncLibrary({ manual: true });
    setRescanning(false);
    // F18: never pretend a failed scan succeeded — surface the real error.
    if (outcome.status === 'ok') {
      showToast(strings.rescanDoneToast);
    } else if (outcome.status === 'failed') {
      showToast(`${strings.syncFailedToast} (${outcome.error.message})`);
    } else if (outcome.reason === 'busy') {
      showToast(strings.syncBusyToast);
    }
    // 'permission' skip: the permission card above already shows the state.
  };

  const confirmReset = () => {
    Alert.alert(strings.resetWatchConfirmTitle, strings.resetWatchConfirmBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.ok,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await useLibraryStore.getState().resetWatchHistory();
            showToast(strings.resetDoneToast);
          })();
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: spacing.xxl }}
    >
      <Text style={styles.header}>{strings.settingsTitle}</Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.permissionSection}</Text>
        <Text style={styles.value}>{permissionLabel}</Text>
        {permission && !permission.granted ? (
          <View style={styles.rowButtons}>
            <Pressable
              style={styles.button}
              onPress={() => {
                void (async () => {
                  await readVideoPermission();
                })();
              }}
            >
              <Text style={styles.buttonText}>{strings.fixPermission}</Text>
            </Pressable>
            <Pressable style={styles.button} onPress={openSystemSettings}>
              <Text style={styles.buttonText}>{strings.openSettings}</Text>
            </Pressable>
          </View>
        ) : null}
        {permission?.limited ? (
          <Text style={styles.valueSecondary}>{strings.expandAccess}</Text>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.librarySection}</Text>
        <Text style={styles.value}>
          {videosCount} {strings.videosCount}
        </Text>
        <Text style={styles.valueSecondary}>
          {strings.lastSync}:{' '}
          {lastSyncAt ? new Date(lastSyncAt).toLocaleString('ar') : strings.never}
        </Text>
        <Pressable
          style={[styles.button, rescanning && styles.buttonDisabled]}
          onPress={() => void rescan()}
          disabled={rescanning}
        >
          <Text style={styles.buttonText}>{rescanning ? strings.rescaning : strings.rescan}</Text>
        </Pressable>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.resetWatch}</Text>
        <Pressable style={styles.buttonDanger} onPress={confirmReset}>
          <Text style={styles.buttonText}>{strings.resetWatch}</Text>
        </Pressable>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.aboutSection}</Text>
        <Text style={styles.value}>
          {strings.appName} — {strings.versionLabel} {aboutVersion}
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.title,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.lg,
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  value: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  valueSecondary: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  rowButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  button: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonDanger: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});

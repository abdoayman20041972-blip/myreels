import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useSettingsStore, DEFAULT_SPEED_OPTIONS } from '@/state/settingsStore';
import { useLibraryStore } from '@/state/libraryStore';
import { syncLibrary } from '@/services/mediaSync';
import { SyncProgressBar } from '@/features/sync/SyncProgressBar';
import { openSystemSettings, readVideoPermission } from '@/services/permissions';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { useUiStore } from '@/state/uiStore';
import { Icon, type IconName } from '@/ui/Icon';
import { resolveVideoOptions, startDownload, type DownloadHandle } from '@/services/downloader';
import type { NoVideoReason, VideoCandidate } from '@/domain/videoUrl';

/**
 * Settings (Phase 2 redesign): row-based sections with icons, switches with
 * pressed feedback and a segmented default-speed picker. Kept behaviors:
 * permission status + fix, rescan (last sync + counts, real failure toasts),
 * reset watch history (confirm), about. No dangerous options.
 */

/** Icon + label + hint + trailing switch. */
function SwitchRow({
  icon,
  label,
  hint,
  value,
  onValueChange,
}: {
  icon: IconName;
  label: string;
  hint: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
}): React.JSX.Element {
  return (
    <View style={styles.row} accessible accessibilityLabel={label}>
      <Icon name={icon} size={22} color={colors.textSecondary} />
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowHint}>{hint}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.disabled, true: colors.accent }}
        thumbColor={colors.text}
      />
    </View>
  );
}

/** Icon + label + optional trailing chevron; whole row is pressable. */
function ActionRow({
  icon,
  label,
  onPress,
  danger = false,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed, disabled && styles.rowDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon name={icon} size={22} color={danger ? colors.accent : colors.textSecondary} />
      <Text style={[styles.rowLabel, danger && styles.rowLabelDanger]}>{label}</Text>
      <Icon name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

function noVideoMessage(reason: NoVideoReason): string {
  switch (reason) {
    case 'stream':
      return strings.downloadNoVideoStreamToast;
    case 'embed':
      return strings.downloadNoVideoEmbedToast;
    case 'hls-encrypted':
      return strings.downloadNoVideoHlsEncryptedToast;
    case 'hls-live':
      return strings.downloadNoVideoHlsLiveToast;
    case 'hls-separate-audio':
      return strings.downloadNoVideoHlsAudioToast;
    case 'hls-unsupported':
      return strings.downloadNoVideoHlsUnsupportedToast;
    default:
      return strings.downloadNoVideoUnknownToast;
  }
}

export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const permission = useSettingsStore((s) => s.permission);
  const muted = useSettingsStore((s) => s.muted);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);
  const hideWatched = useSettingsStore((s) => s.hideWatched);
  const defaultSpeed = useSettingsStore((s) => s.defaultSpeed);
  const setMuted = useSettingsStore((s) => s.setMuted);
  const setHapticsEnabled = useSettingsStore((s) => s.setHapticsEnabled);
  const setHideWatched = useSettingsStore((s) => s.setHideWatched);
  const setDefaultSpeed = useSettingsStore((s) => s.setDefaultSpeed);
  const lastSyncAt = useLibraryStore((s) => s.lastSyncAt);
  const videosCount = useLibraryStore((s) => s.videos.size);
  const watchStats = useLibraryStore((s) => {
    let watched = 0;
    let liked = 0;
    for (const v of s.videos.values()) {
      if (v.is_missing === 1) {
        continue;
      }
      if (v.is_seen === 1) {
        watched += 1;
      }
      if (v.liked === 1) {
        liked += 1;
      }
    }
    return `${watched} ${strings.statsWatched} · ${liked} ${strings.statsLiked}`;
  });
  const [rescanning, setRescanning] = useState(false);
  const showToast = useUiStore((s) => s.showToast);
  const [aboutVersion, setAboutVersion] = useState('1.0.0');
  const [link, setLink] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const busy = analyzing || downloading;
  const [progress, setProgress] = useState<number | null>(null);
  const handleRef = useRef<DownloadHandle | null>(null);
  const [options, setOptions] = useState<VideoCandidate[] | null>(null);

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

  const runDownload = async (candidate: VideoCandidate) => {
    setOptions(null);
    setProgress(null);
    setDownloading(true);
    const handle = startDownload(candidate, setProgress);
    handleRef.current = handle;
    const outcome = await handle.result;
    handleRef.current = null;
    setDownloading(false);
    setProgress(null);
    if (outcome.status === 'ok') {
      setLink('');
      showToast(strings.downloadDoneToast);
    } else if (outcome.status === 'cancelled') {
      showToast(strings.downloadCancelledToast);
    } else if (outcome.status === 'no-permission') {
      showToast(strings.downloadNoPermissionToast);
    } else {
      showToast(`${strings.downloadFailedToast} (${outcome.error.message})`);
    }
  };

  const cancelDownload = () => {
    void handleRef.current?.cancel();
  };

  const onDownloadPress = async () => {
    setAnalyzing(true);
    const outcome = await resolveVideoOptions(link);
    setAnalyzing(false);
    switch (outcome.status) {
      case 'ok':
        if (outcome.candidates.length === 1) {
          await runDownload(outcome.candidates[0]);
        } else {
          setOptions(outcome.candidates);
        }
        break;
      case 'invalid-url':
        showToast(strings.downloadInvalidToast);
        break;
      case 'no-permission':
        showToast(strings.downloadNoPermissionToast);
        break;
      case 'no-video':
        showToast(noVideoMessage(outcome.reason));
        break;
      default:
        showToast(`${strings.downloadFailedToast} (${outcome.error.message})`);
    }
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

      {/* ── Playback ─────────────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.playbackSection}</Text>
        <SwitchRow
          icon="volume-medium"
          label={strings.muteSetting}
          hint={strings.muteSettingHint}
          value={muted}
          onValueChange={(next) => void setMuted(next)}
        />
        <SwitchRow
          icon="pulse"
          label={strings.hapticsSetting}
          hint={strings.hapticsSettingHint}
          value={hapticsEnabled}
          onValueChange={(next) => void setHapticsEnabled(next)}
        />
        <SwitchRow
          icon="eye-off-outline"
          label={strings.hideWatchedSetting}
          hint={strings.hideWatchedSettingHint}
          value={hideWatched}
          onValueChange={(next) => void setHideWatched(next)}
        />

        {/* Default speed: segmented chips */}
        <View style={styles.row}>
          <Icon name="speedometer" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{strings.defaultSpeedSetting}</Text>
            <Text style={styles.rowHint}>{strings.defaultSpeedSettingHint}</Text>
          </View>
        </View>
        <View style={styles.chipRow}>
          {DEFAULT_SPEED_OPTIONS.map((rate) => {
            const selected = rate === defaultSpeed;
            return (
              <Pressable
                key={rate}
                style={[styles.chip, selected && styles.chipSelected]}
                onPress={() => void setDefaultSpeed(rate)}
                accessibilityRole="button"
                accessibilityLabel={`${strings.defaultSpeedSetting} ${rate}x`}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{rate}x</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* ── Gestures (Phase 6) ───────────────────────────────── */}
      {/* Hidden interactions need a place to be discovered; these are
          informational rows, not controls. */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.gesturesSection}</Text>
        <View style={styles.row} accessible accessibilityLabel={strings.gestureDoubleTapTitle}>
          <Icon name="heart-outline" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{strings.gestureDoubleTapTitle}</Text>
            <Text style={styles.rowHint}>{strings.gestureDoubleTapHint}</Text>
          </View>
        </View>
        <View style={styles.row} accessible accessibilityLabel={strings.gestureHoldTitle}>
          <Icon name="play-forward" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{strings.gestureHoldTitle}</Text>
            <Text style={styles.rowHint}>{strings.gestureHoldHint}</Text>
          </View>
        </View>
        <View style={styles.row} accessible accessibilityLabel={strings.gestureSeekTitle}>
          <Icon name="swap-horizontal" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{strings.gestureSeekTitle}</Text>
            <Text style={styles.rowHint}>{strings.gestureSeekHint}</Text>
          </View>
        </View>
        <View style={styles.row} accessible accessibilityLabel={strings.gesturePinchTitle}>
          <Icon name="expand" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{strings.gesturePinchTitle}</Text>
            <Text style={styles.rowHint}>{strings.gesturePinchHint}</Text>
          </View>
        </View>
      </View>

      {/* ── Permission ───────────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.permissionSection}</Text>
        <View style={styles.row}>
          <Icon
            name={permission?.granted ? 'lock-open-outline' : 'lock-closed-outline'}
            size={22}
            color={colors.textSecondary}
          />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{permissionLabel}</Text>
            {permission?.limited ? (
              <Text style={styles.rowHint}>{strings.expandAccess}</Text>
            ) : null}
          </View>
        </View>
        {permission && !permission.granted ? (
          <>
            <ActionRow icon="refresh-outline" label={strings.fixPermission} onPress={() => void readVideoPermission()} />
            <ActionRow icon="settings-outline" label={strings.openSettings} onPress={openSystemSettings} />
          </>
        ) : null}
      </View>

      {/* ── Library ──────────────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.librarySection}</Text>
        {/* Scan progress (Phase 3): visible for background syncs too, not
            only for the manual rescan row below. */}
        <SyncProgressBar />
        <View style={styles.row}>
          <Icon name="videocam-outline" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>
              {videosCount} {strings.videosCount}
            </Text>
            <Text style={styles.rowHint}>
              {strings.lastSync}:{' '}
              {lastSyncAt ? new Date(lastSyncAt).toLocaleString('ar') : strings.never}
            </Text>
          </View>
        </View>
        {/* Phase 4: watched / liked snapshot — updates live with the feed. */}
        <View style={styles.row}>
          <Icon name="stats-chart-outline" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{watchStats}</Text>
          </View>
        </View>
        <ActionRow
          icon="sync-outline"
          label={rescanning ? strings.rescaning : strings.rescan}
          onPress={() => void rescan()}
          disabled={rescanning}
        />
      </View>

      {/* ── Download by link ────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.downloadSection}</Text>
        <Text style={styles.valueSecondary}>{strings.downloadHint}</Text>
        <TextInput
          style={styles.input}
          value={link}
          onChangeText={(t) => { setLink(t); setOptions(null); }}
          placeholder={strings.downloadPlaceholder}
          placeholderTextColor={colors.disabled}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          editable={!busy}
        />
        {downloading ? (
          <View style={styles.qualityList}>
            <Text style={styles.value}>
              {progress !== null ? `${strings.downloading} ${Math.round(progress * 100)}%` : strings.downloading}
            </Text>
            <Pressable style={styles.button} onPress={cancelDownload}>
              <Text style={styles.buttonText}>{strings.downloadCancelDownload}</Text>
            </Pressable>
          </View>
        ) : options ? (
          <View style={styles.qualityList}>
            <Text style={styles.value}>{strings.downloadChooseQuality}</Text>
            {options.map((o, i) => (
              <Pressable
                key={o.url}
                style={[styles.button, busy && styles.buttonDisabled]}
                disabled={busy}
                onPress={() => void runDownload(o)}
              >
                <Text style={styles.buttonText}>
                  {o.label}{options.filter((x) => x.label === o.label).length > 1 ? ` (${i + 1})` : ''}
                </Text>
              </Pressable>
            ))}
            <Pressable style={styles.button} onPress={() => setOptions(null)}>
              <Text style={styles.buttonText}>{strings.downloadCancel}</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            style={[styles.button, (busy || !link.trim()) && styles.buttonDisabled]}
            onPress={() => void onDownloadPress()}
            disabled={busy || !link.trim()}
          >
            <Text style={styles.buttonText}>{analyzing ? strings.downloadAnalyzing : strings.downloadButton}</Text>
          </Pressable>
        )}
      </View>

      {/* ── Reset watch history ──────────────────────────────── */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.resetWatch}</Text>
        <ActionRow icon="time-outline" label={strings.resetWatch} onPress={confirmReset} danger />
      </View>

      {/* ── About ────────────────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{strings.aboutSection}</Text>
        <View style={styles.row}>
          <Icon name="information-circle-outline" size={22} color={colors.textSecondary} />
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>
              {strings.appName} — {strings.versionLabel} {aboutVersion}
            </Text>
          </View>
        </View>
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
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sectionTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitTarget,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.card,
  },
  rowPressed: {
    backgroundColor: colors.elevated,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  rowLabel: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  rowLabelDanger: {
    color: colors.accent,
  },
  rowHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  chip: {
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    minWidth: 56,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipSelected: {
    backgroundColor: colors.elevated,
    borderColor: colors.accent,
  },
  chipText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  chipTextSelected: {
    color: colors.accent,
    fontFamily: fonts.bold,
  },
  value: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.sm,
  },
  valueSecondary: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
  },
  input: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  qualityList: {
    gap: spacing.sm,
  },
  button: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    minHeight: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});

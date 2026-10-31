import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { useSettingsStore, DEFAULT_SPEED_OPTIONS } from '@/state/settingsStore';
import type { DefaultSpeed } from '@/domain/playbackRate';
import { useLibraryStore } from '@/state/libraryStore';
import { useLockStore } from '@/state/lockStore';
import { useUiStore } from '@/state/uiStore';
import { syncLibrary } from '@/services/mediaSync';
import { SyncProgressBar } from '@/features/sync/SyncProgressBar';
import { openSystemSettings, readVideoPermission } from '@/services/permissions';
import { isBiometricAvailable, authenticateUser } from '@/services/appLock';
import { openDatabase } from '@/data/db';
import { SETTINGS_KEYS, getSetting } from '@/data/settingsRepo';
import { isLibraryVisible } from '@/domain/visibility';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { ColorSwatches } from '@/features/settings/ColorSwatches';
import {
  PasswordPrompt,
  type PasswordPromptMode,
} from '@/features/security/PasswordPrompt';
import { useHiddenAccess } from '@/features/security/useHiddenAccess';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { resolveVideoOptions, startDownload, type DownloadHandle } from '@/services/downloader';
import { normalizeCobaltServerUrl } from '@/domain/cobalt';
import type { NoVideoReason, VideoCandidate } from '@/domain/videoUrl';

/**
 * Settings (v2.1 redesign): sectioned cards built from SettingsSection /
 * SettingRow / SegmentedControl / ColorSwatches. Kept behaviors: permission
 * status + fix, rescan with real failure toasts, link download, reset watch
 * history with confirm, about. New sections: appearance & customization,
 * privacy & security (app lock + hidden folder).
 */

/** Speed options in ONE row (fixes the old wrapping layout). */
const SPEED_OPTIONS: readonly SegmentOption<number>[] = DEFAULT_SPEED_OPTIONS.map((rate) => ({
  value: rate,
  label: `${rate}x`,
}));

const THICKNESS_OPTIONS: readonly SegmentOption<number>[] = [
  { value: 2, label: strings.thin },
  { value: 3, label: strings.normal },
  { value: 4, label: strings.thick },
];

const LOCK_TIMEOUT_OPTIONS: readonly SegmentOption<number>[] = [
  { value: 0, label: strings.lockImmediately },
  { value: 30, label: strings.lock30 },
  { value: 60, label: strings.lock1m },
  { value: 300, label: strings.lock5m },
];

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
    case 'cobalt-unreachable':
      return strings.downloadNoVideoCobaltUnreachableToast;
    case 'cobalt-invalid':
      return strings.downloadNoVideoCobaltInvalidToast;
    case 'cobalt-auth':
      return strings.downloadNoVideoCobaltAuthToast;
    case 'cobalt-turnstile':
      return strings.downloadNoVideoCobaltTurnstileToast;
    case 'cobalt-unsupported':
      return strings.downloadNoVideoCobaltUnsupportedToast;
    case 'cobalt-private':
      return strings.downloadNoVideoCobaltPrivateToast;
    case 'cobalt-busy':
      return strings.downloadNoVideoCobaltBusyToast;
    case 'cobalt-local-down':
      return strings.downloadNoVideoCobaltLocalDownToast;
    case 'cobalt-no-video':
      return strings.downloadNoVideoCobaltNoVideoToast;
    default:
      return strings.downloadNoVideoUnknownToast;
  }
}

export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const showToast = useUiStore((s) => s.showToast);
  const { openHidden, prompt: hiddenPrompt } = useHiddenAccess();

  const permission = useSettingsStore((s) => s.permission);
  const muted = useSettingsStore((s) => s.muted);
  const muteOnLaunch = useSettingsStore((s) => s.muteOnLaunch);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);
  const hideWatched = useSettingsStore((s) => s.hideWatched);
  const defaultSpeed = useSettingsStore((s) => s.defaultSpeed);
  const accentColor = useSettingsStore((s) => s.accentColor);
  const showActionLabels = useSettingsStore((s) => s.showActionLabels);
  const showFolderChip = useSettingsStore((s) => s.showFolderChip);
  const showFilename = useSettingsStore((s) => s.showFilename);
  const progressThickness = useSettingsStore((s) => s.progressThickness);
  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const lockTimeoutSec = useSettingsStore((s) => s.lockTimeoutSec);
  const hiddenFolderVisible = useSettingsStore((s) => s.hiddenFolderVisible);
  const hiddenPwHash = useSettingsStore((s) => s.hiddenPwHash);
  const hiddenBiometricUnlock = useSettingsStore((s) => s.hiddenBiometricUnlock);
  const dailyDeleteEnabled = useSettingsStore((s) => s.dailyDeleteEnabled);
  const cobaltServerUrl = useSettingsStore((s) => s.cobaltServerUrl);
  const cobaltApiKey = useSettingsStore((s) => s.cobaltApiKey);

  const setMuted = useSettingsStore((s) => s.setMuted);
  const setMuteOnLaunch = useSettingsStore((s) => s.setMuteOnLaunch);
  const setHapticsEnabled = useSettingsStore((s) => s.setHapticsEnabled);
  const setHideWatched = useSettingsStore((s) => s.setHideWatched);
  const setDefaultSpeed = useSettingsStore((s) => s.setDefaultSpeed);
  const setAccentColor = useSettingsStore((s) => s.setAccentColor);
  const setShowActionLabels = useSettingsStore((s) => s.setShowActionLabels);
  const setShowFolderChip = useSettingsStore((s) => s.setShowFolderChip);
  const setShowFilename = useSettingsStore((s) => s.setShowFilename);
  const setProgressThickness = useSettingsStore((s) => s.setProgressThickness);
  const setAppLockEnabled = useSettingsStore((s) => s.setAppLockEnabled);
  const setLockTimeoutSec = useSettingsStore((s) => s.setLockTimeoutSec);
  const setHiddenFolderVisible = useSettingsStore((s) => s.setHiddenFolderVisible);
  const setHiddenBiometricUnlock = useSettingsStore((s) => s.setHiddenBiometricUnlock);
  const setDailyDeleteEnabled = useSettingsStore((s) => s.setDailyDeleteEnabled);
  const setCobaltServer = useSettingsStore((s) => s.setCobaltServer);
  const setCobaltApiKey = useSettingsStore((s) => s.setCobaltApiKey);

  const lastSyncAt = useLibraryStore((s) => s.lastSyncAt);
  const commentCount = useLibraryStore((s) => {
    let total = 0;
    for (const c of Object.values(s.commentCounts)) {
      total += c;
    }
    return total;
  });
  const videosCount = useLibraryStore((s) => {
    let total = 0;
    for (const v of s.videos.values()) {
      if (isLibraryVisible(v)) {
        total += 1;
      }
    }
    return total;
  });
  const watchStats = useLibraryStore((s) => {
    let watched = 0;
    let liked = 0;
    for (const v of s.videos.values()) {
      if (!isLibraryVisible(v)) {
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
  const [aboutVersion, setAboutVersion] = useState('1.0.0');
  const [link, setLink] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const busy = analyzing || downloading;
  const [progress, setProgress] = useState<number | null>(null);
  const handleRef = useRef<DownloadHandle | null>(null);
  const [options, setOptions] = useState<VideoCandidate[] | null>(null);
  const [pwMode, setPwMode] = useState<PasswordPromptMode | null>(null);
  const [lastDailyDelete, setLastDailyDelete] = useState<string | null>(null);
  // v2.3 — cobalt server drafts: typed locally, committed on blur so we do
  // not hit the DB on every keystroke. Re-synced with the store via React's
  // documented "adjust state during render" pattern (hydration, commits).
  const [serverDraft, setServerDraft] = useState(cobaltServerUrl);
  const [keyDraft, setKeyDraft] = useState(cobaltApiKey);
  const [syncedServer, setSyncedServer] = useState(cobaltServerUrl);
  if (syncedServer !== cobaltServerUrl) {
    setSyncedServer(cobaltServerUrl);
    setServerDraft(cobaltServerUrl);
  }
  const [syncedKey, setSyncedKey] = useState(cobaltApiKey);
  if (syncedKey !== cobaltApiKey) {
    setSyncedKey(cobaltApiKey);
    setKeyDraft(cobaltApiKey);
  }

  const commitServer = async () => {
    const raw = serverDraft.trim();
    if (!raw) {
      await setCobaltServer('');
      return;
    }
    const normalized = normalizeCobaltServerUrl(raw);
    if (!normalized) {
      showToast(strings.cobaltInvalidServerToast);
      return; // keep the draft so the user can fix the typo
    }
    setServerDraft(normalized);
    await setCobaltServer(normalized);
    showToast(strings.cobaltSavedToast);
  };

  const commitKey = async () => {
    await setCobaltApiKey(keyDraft);
  };

  useEffect(() => {
    const v = Constants.expoConfig?.version ?? '1.0.0';
    setAboutVersion(v);
  }, []);

  // v2.2 — when the daily auto-delete last ran (info row).
  useEffect(() => {
    void (async () => {
      const db = await openDatabase();
      const raw = await getSetting(db, SETTINGS_KEYS.lastDailyDeleteAt);
      if (!raw) {
        setLastDailyDelete(null);
        return;
      }
      const [y, m, d] = raw.split('-').map(Number);
      setLastDailyDelete(
        Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)
          ? new Date(y, m - 1, d).toLocaleDateString('ar')
          : raw,
      );
    })();
  }, [dailyDeleteEnabled]);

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
    // 'permission' skip: the permission rows above already show the state.
  };

  const runDownload = async (candidate: VideoCandidate) => {
    setOptions(null);
    setProgress(null);
    setDownloading(true);
    // v2.3.2 — a download in flight suppresses the app-lock re-engaging on
    // resume (the user hops out to grab links and straight back in).
    useUiStore.getState().setDownloadActive(true);
    const handle = startDownload(candidate, setProgress);
    handleRef.current = handle;
    const outcome = await handle.result;
    handleRef.current = null;
    setDownloading(false);
    setProgress(null);
    useUiStore.getState().setDownloadActive(false);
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
    // v2.3 — pass the configured cobalt server (if any) to the resolver.
    const s = useSettingsStore.getState();
    const cobalt = s.cobaltServerUrl
      ? { serverUrl: s.cobaltServerUrl, apiKey: s.cobaltApiKey || undefined }
      : undefined;
    const outcome = await resolveVideoOptions(link, cobalt);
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

  // ── v2.2 — daily auto-delete toggle: destructive, so it needs an explicit
  // confirmation the first time it is turned on.
  const toggleDailyDelete = (next: boolean) => {
    if (!next) {
      void setDailyDeleteEnabled(false);
      return;
    }
    Alert.alert(strings.dailyDeleteConfirmTitle, strings.dailyDeleteConfirmBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.confirm,
        style: 'destructive',
        onPress: () => {
          void setDailyDeleteEnabled(true);
          showToast(strings.dailyDeleteOnToast);
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingBottom: 24 + 58 + insets.bottom,
      }}
    >
      <Text style={styles.header}>{strings.settingsTitle}</Text>

      {/* ── 1. التشغيل ────────────────────────────────────────── */}
      <SettingsSection title={strings.playbackSection}>
        <SettingRow
          icon="volume-medium"
          label={strings.muteSetting}
          hint={strings.muteSettingHint}
          variant="switch"
          value={muted}
          onValueChange={(next) => void setMuted(next)}
        />
        <SettingRow
          icon="volume-off-outline"
          label={strings.muteOnLaunch}
          hint={strings.muteOnLaunchHint}
          variant="switch"
          value={muteOnLaunch}
          onValueChange={(next) => void setMuteOnLaunch(next)}
        />
        <SettingRow
          icon="pulse"
          label={strings.hapticsSetting}
          hint={strings.hapticsSettingHint}
          variant="switch"
          value={hapticsEnabled}
          onValueChange={(next) => void setHapticsEnabled(next)}
        />
        <SettingRow
          icon="eye-off-outline"
          label={strings.hideWatchedSetting}
          hint={strings.hideWatchedSettingHint}
          variant="switch"
          value={hideWatched}
          onValueChange={(next) => void setHideWatched(next)}
        />
        <SettingRow
          icon="speedometer"
          label={strings.defaultSpeedSetting}
          hint={strings.defaultSpeedSettingHint}
          variant="info"
          last
        />
        <SegmentedControl options={SPEED_OPTIONS} selected={defaultSpeed} onSelect={(rate) => void setDefaultSpeed(rate as DefaultSpeed)} />
      </SettingsSection>

      {/* ── 2. المظهر والتخصيص ───────────────────────────────── */}
      <SettingsSection title={strings.settingsAppearance}>
        <SettingRow icon="color-palette" label={strings.accentColor} variant="info" last />
        <ColorSwatches selected={accentColor} onSelect={(hex) => void setAccentColor(hex)} />
        <SettingRow
          icon="text"
          label={strings.showActionLabels}
          hint={strings.showActionLabelsHint}
          variant="switch"
          value={showActionLabels}
          onValueChange={(next) => void setShowActionLabels(next)}
        />
        <SettingRow
          icon="folder-outline"
          label={strings.showFolderChip}
          hint={strings.showFolderChipHint}
          variant="switch"
          value={showFolderChip}
          onValueChange={(next) => void setShowFolderChip(next)}
        />
        <SettingRow
          icon="document-text-outline"
          label={strings.showFilename}
          hint={strings.showFilenameHint}
          variant="switch"
          value={showFilename}
          onValueChange={(next) => void setShowFilename(next)}
        />
        <SettingRow icon="reorder-four" label={strings.progressThickness} variant="info" last />
        <SegmentedControl
          options={THICKNESS_OPTIONS}
          selected={progressThickness}
          onSelect={(t) => void setProgressThickness(t as 2 | 3 | 4)}
        />
      </SettingsSection>

      {/* ── 3. الإيماءات (info card) ──────────────────────────── */}
      <SettingsSection title={strings.gesturesSection}>
        <SettingRow
          icon="heart-outline"
          label={strings.gestureDoubleTapTitle}
          hint={strings.gestureDoubleTapHint}
        />
        <SettingRow icon="play-forward" label={strings.gestureHoldTitle} hint={strings.gestureHoldHint} />
        <SettingRow icon="swap-horizontal" label={strings.gestureSeekTitle} hint={strings.gestureSeekHint} />
        <SettingRow icon="expand" label={strings.gesturePinchTitle} hint={strings.gesturePinchHint} last />
      </SettingsSection>

      {/* ── 4. الخصوصية والأمان ───────────────────────────────── */}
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

      {/* ── 5. المكتبة (count, scan, stats, permission) ───────── */}
      <SettingsSection title={strings.librarySection}>
        <SyncProgressBar />
        <SettingRow
          icon="videocam-outline"
          label={`${videosCount} ${strings.videosCount}`}
          hint={`${strings.lastSync}: ${lastSyncAt ? new Date(lastSyncAt).toLocaleString('ar') : strings.never}`}
        />
        <SettingRow icon="stats-chart-outline" label={watchStats} />
        <SettingRow
          icon="sync-outline"
          label={rescanning ? strings.rescaning : strings.rescan}
          variant="action"
          onPress={() => void rescan()}
        />
        <SettingRow
          icon={permission?.granted ? 'lock-open-outline' : 'lock-closed-outline'}
          label={permissionLabel}
          hint={permission?.limited ? strings.expandAccess : undefined}
        />
        {permission && !permission.granted ? (
          <SettingRow
            icon="refresh-outline"
            label={strings.fixPermission}
            variant="action"
            onPress={() => void readVideoPermission()}
          />
        ) : null}
        {permission && !permission.granted ? (
          <SettingRow
            icon="settings-outline"
            label={strings.openSettings}
            variant="action"
            onPress={openSystemSettings}
            last
          />
        ) : null}
      </SettingsSection>

      {/* ── 6. تعليقاتي (v2.2) ───────────────────────────────── */}
      <SettingsSection title={strings.myCommentsSection}>
        <SettingRow
          icon="chatbubbles-outline"
          label={strings.myCommentsRow}
          hint={`${commentCount} ${strings.myCommentsCountHint} — ${strings.myCommentsHint}`}
          variant="action"
          onPress={() => router.push('/comments-history')}
          last
        />
      </SettingsSection>

      {/* ── 7. تنزيل برابط ───────────────────────────────────── */}
      <SettingsSection title={strings.downloadSection}>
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

        {/* v2.3 — self-hosted cobalt server: unlocks TikTok/Instagram/X/… links. */}
        <Text style={styles.valueSecondary}>{strings.cobaltServerHint}</Text>
        <TextInput
          style={styles.input}
          value={serverDraft}
          onChangeText={setServerDraft}
          onEndEditing={() => void commitServer()}
          placeholder={strings.cobaltServerPlaceholder}
          placeholderTextColor={colors.disabled}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          accessibilityLabel={strings.cobaltServerPlaceholder}
        />
        <TextInput
          style={[styles.input, styles.inputGap]}
          value={keyDraft}
          onChangeText={setKeyDraft}
          onEndEditing={() => void commitKey()}
          placeholder={strings.cobaltApiKeyPlaceholder}
          placeholderTextColor={colors.disabled}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={strings.cobaltApiKeyPlaceholder}
        />
      </SettingsSection>

      {/* ── 8. البيانات ──────────────────────────────────────── */}
      <SettingsSection title={strings.resetWatch}>
        <SettingRow
          icon="time-outline"
          label={strings.resetWatch}
          variant="danger"
          onPress={confirmReset}
          last
        />
      </SettingsSection>

      {/* ── 9. حذف الفيديوهات (v2.2) ──────────────────────────── */}
      <SettingsSection title={strings.deleteVideosSection}>
        <SettingRow
          icon="trash-outline"
          label={strings.dailyDeleteSetting}
          hint={strings.dailyDeleteHint}
          variant="switch"
          value={dailyDeleteEnabled}
          onValueChange={toggleDailyDelete}
        />
        <SettingRow
          icon="calendar-clear-outline"
          label={strings.lastDailyDelete}
          hint={lastDailyDelete ?? strings.never}
          last
        />
      </SettingsSection>

      {/* ── 10. حول ─────────────────────────────────────────── */}
      <SettingsSection title={strings.aboutSection}>
        <SettingRow
          icon="information-circle-outline"
          label={`${strings.appName} — ${strings.versionLabel} ${aboutVersion}`}
          last
        />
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
    fontSize: 28,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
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
    paddingVertical: spacing.sm,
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
    marginHorizontal: spacing.sm,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  inputGap: {
    marginTop: spacing.sm,
  },
  qualityList: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  button: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    minHeight: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.sm,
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

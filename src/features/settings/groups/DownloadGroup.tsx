import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { resolveVideoOptions, startDownload, type DownloadHandle } from '@/services/downloader';
import { normalizeCobaltServerUrl } from '@/domain/cobalt';
import type { NoVideoReason, VideoCandidate } from '@/domain/videoUrl';

/**
 * v3.0 — settings sub-page body: تنزيل برابط (direct link, quality picker,
 * progress + cancel, self-hosted cobalt server). The whole download flow now
 * lives here instead of bloating the main settings page.
 */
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

export function DownloadGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  const cobaltServerUrl = useSettingsStore((s) => s.cobaltServerUrl);
  const cobaltApiKey = useSettingsStore((s) => s.cobaltApiKey);
  const setCobaltServer = useSettingsStore((s) => s.setCobaltServer);
  const setCobaltApiKey = useSettingsStore((s) => s.setCobaltApiKey);

  const [link, setLink] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const busy = analyzing || downloading;
  const [progress, setProgress] = useState<number | null>(null);
  const handleRef = useRef<DownloadHandle | null>(null);
  const [options, setOptions] = useState<VideoCandidate[] | null>(null);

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

  return (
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
  );
}

const styles = StyleSheet.create({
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

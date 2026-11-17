import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useSettingsStore } from '@/state/settingsStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SyncProgressBar } from '@/features/sync/SyncProgressBar';
import { syncLibrary } from '@/services/mediaSync';
import { openSystemSettings, readVideoPermission } from '@/services/permissions';
import { isLibraryVisible } from '@/domain/visibility';
import { formatDateTimeArabic } from '@/domain/timestamp';
import { pluralizeCount } from '@/domain/arabicPlural';
import { strings } from '@/ui/strings.ar';
import { Icon } from '@/ui/Icon';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing, tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: المكتبة (sync progress, counts, stats,
 * rescan, permission status + fixes).
 *
 * v6.8 — «إعادة فحص المعرض» graduated from a plain list row to a real
 * TONAL ACTION BUTTON (accent-tinted fill + border + refresh glyph, live
 * spinner while the scan runs), so the screen's one prominent action reads
 * as one.
 */
export function LibraryGroup(): React.JSX.Element {
  const router = useRouter();
  const showToast = useUiStore((s) => s.showToast);
  const accent = useAccent();
  const permission = useSettingsStore((s) => s.permission);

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
  // v3.1 — app-only and hidden-folder counts (the settings index shows the
  // same numbers; here they sit with the rest of the library stats).
  const appOnlyCount = useLibraryStore((s) => {
    let total = 0;
    for (const v of s.videos.values()) {
      if (v.is_missing === 0 && v.is_private === 1) {
        total += 1;
      }
    }
    return total;
  });
  const hiddenCount = useLibraryStore((s) => {
    let total = 0;
    for (const v of s.videos.values()) {
      if (v.is_missing === 0 && v.is_hidden === 1) {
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

  return (
    <SettingsSection title={strings.librarySection}>
      <SyncProgressBar />
      {/* v6.5.2 — "2026/11/17 — 1:51 م": toLocaleString('ar') glued the
          time straight onto the date with no separator. */}
      <SettingRow
        icon="videocam-outline"
          tint={tints.cyan}
        label={pluralizeCount(videosCount, strings.videosCountForms)}
        hint={`${strings.lastSync}: ${
          lastSyncAt ? formatDateTimeArabic(lastSyncAt) : strings.never
        }`}
      />
      <SettingRow
        icon="shield-checkmark-outline"
          tint={tints.green}
        label={`${pluralizeCount(appOnlyCount, strings.videosCountForms)} — ${strings.appOnlyCountLabel}`}
        hint={strings.appOnlyCountHint}
      />
      <SettingRow
        icon="eye-off-outline"
          tint={tints.amber}
        label={`${pluralizeCount(hiddenCount, strings.videosCountForms)} — ${strings.hiddenCountLabel}`}
        hint={strings.hiddenCountHint}
      />
      <SettingRow icon="stats-chart-outline"
          tint={tints.violet} label={watchStats} />
      <SettingRow
        icon="chatbubbles-outline"
          tint={tints.pink}
        label={strings.myCommentsRow}
        hint={`${pluralizeCount(commentCount, strings.commentsCountForms)} — ${strings.myCommentsHint}`}
        variant="action"
        onPress={() => router.push('/comments-history')}
      />
      {/* v6.8 — the rescan ACTION as a tonal button: accent-tinted fill +
          border + refresh glyph (spinner while it runs) — a full-width,
          comfortable target instead of a plain row among info rows. */}
      <Pressable
        style={({ pressed }) => [
          styles.rescanButton,
          {
            backgroundColor: withAlpha(accent, pressed ? 0.2 : 0.12),
            borderColor: withAlpha(accent, pressed ? 0.55 : 0.4),
          },
        ]}
        onPress={() => void rescan()}
        disabled={rescanning}
        accessibilityRole="button"
        accessibilityLabel={strings.rescan}
        accessibilityState={{ busy: rescanning }}
      >
        {rescanning ? (
          <ActivityIndicator size="small" color={accent} />
        ) : (
          <Icon name="refresh" size={18} color={accent} />
        )}
        <Text style={styles.rescanText} numberOfLines={1}>
          {rescanning ? strings.rescaning : strings.rescan}
        </Text>
      </Pressable>
      <SettingRow
        icon={permission?.granted ? 'lock-open-outline' : 'lock-closed-outline'}
        label={permissionLabel}
        hint={permission?.limited ? strings.expandAccess : undefined}
      />
      {permission && !permission.granted ? (
        <SettingRow
          icon="refresh-outline"
          tint={tints.blue}
          label={strings.fixPermission}
          variant="action"
          onPress={() => void readVideoPermission()}
        />
      ) : null}
      {permission && !permission.granted ? (
        <SettingRow
          icon="settings-outline"
          tint={tints.red}
          label={strings.openSettings}
          variant="action"
          onPress={openSystemSettings}
          last
        />
      ) : null}
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  /** v6.8 — the tonal rescan action button. */
  rescanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    minHeight: 48,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rescanText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
});

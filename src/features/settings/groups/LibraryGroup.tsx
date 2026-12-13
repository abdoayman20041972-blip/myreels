import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSettingsStore } from '@/state/settingsStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SyncProgressBar } from '@/features/sync/SyncProgressBar';
import { SegmentedControl } from '@/features/settings/SegmentedControl';
import { SELECTION_CAP_CHOICES, type SelectionCap } from '@/domain/selectionCap';
import { useSelectionCapStore } from '@/state/selectionCapStore';
import { syncLibrary } from '@/services/mediaSync';
import { openSystemSettings, readVideoPermission } from '@/services/permissions';
import { useDecoyStore } from '@/state/decoyStore';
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
  // 8.2.0 — the multi-select batch size.
  const selectionCap = useSelectionCapStore((s) => s.cap);
  const showToast = useUiStore((s) => s.showToast);
  const accent = useAccent();
  const permission = useSettingsStore((s) => s.permission);

  const decoyActive = useDecoyStore((s) => s.active);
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
  // v3.1 — the app-only count sits with the rest of the library stats.
  const appOnlyCount = useLibraryStore((s) => {
    let total = 0;
    for (const v of s.videos.values()) {
      if (v.is_missing === 0 && v.is_private === 1) {
        total += 1;
      }
    }
    return total;
  });
  // v6.8.1 — the HIDDEN-folder count row is GONE: the folder's size is not
  // shown anywhere in the app anymore (task: no hidden counts, period).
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
      {/* v6.8.1 — hint-free row, padded (matchHintHeight) to the exact height
          and label offset of the live-value rows around it. */}
      {decoyActive ? null : (
        <SettingRow
          icon="shield-checkmark-outline"
          tint={tints.green}
          label={`${pluralizeCount(appOnlyCount, strings.videosCountForms)} — ${strings.appOnlyCountLabel}`}
          matchHintHeight
        />
      )}
      <SettingRow icon="stats-chart-outline" tint={tints.violet} label={watchStats} matchHintHeight />
      <SettingRow
        icon="chatbubbles-outline"
        tint={tints.pink}
        label={strings.myCommentsRow}
        hint={pluralizeCount(commentCount, strings.commentsCountForms)}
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
      {/* 8.2.0 — the multi-select batch size («تحديد الكل» selects this many). */}
      <View style={styles.capBlock}>
        <Text style={styles.capLabel}>{strings.selectionCapLabel}</Text>
        <SegmentedControl
          options={SELECTION_CAP_CHOICES.map((n) => ({ value: n, label: String(n) }))}
          selected={selectionCap}
          onSelect={(n) => void useSelectionCapStore.getState().setCap(n as SelectionCap)}
        />
        <Text style={styles.capHint}>{strings.selectionCapHint}</Text>
      </View>
      {/* v6.10.2 (S-09) — the permission block's three states:
          - denied: status + «إصلاح الوصول» + «فتح إعدادات النظام»;
          - LIMITED (Android 14+ partial grant): status + «توسيع التحديد» +
            «فتح إعدادات النظام» — the limited case used to show NO fix at
            all because the rows keyed on !granted only;
          - granted in full: the status row closes the card with `last` (no
            dangling divider under the final row). */}
      <SettingRow
        icon={permission?.granted ? 'lock-open-outline' : 'lock-closed-outline'}
        label={permissionLabel}
        matchHintHeight
        testID="permission-status-row"
        last={Boolean(permission?.granted && !permission?.limited)}
      />
      {permission && (!permission.granted || permission.limited) ? (
        <SettingRow
          icon="refresh-outline"
          tint={tints.blue}
          label={permission.limited ? strings.expandAccess : strings.fixPermission}
          variant="action"
          onPress={() => void readVideoPermission()}
        />
      ) : null}
      {permission && (!permission.granted || permission.limited) ? (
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
  rescanText: {    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  /** 8.2.0 — the «حد التحديد» block: label, the five choices, one hint line. */
  capBlock: {
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  capLabel: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  capHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
  },
});

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as KeepAwake from 'expo-keep-awake';
import { DecoyGuard } from '@/features/security/DecoyGuard';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { appAlert } from '@/ui/appDialog';
import { useUiStore } from '@/state/uiStore';
import { useScreenCapturePolicy } from '@/ui/useScreenCapturePolicy';
import { facadeCovering } from '@/state/facadeStore';
import { formatBytes } from '@/domain/spaceAnalyzer';
import type { MigrationMode } from '@/domain/storageRoot';
import { megabytes, missingSpaceMessage } from '@/domain/storageMessages';
import { hasAllFilesAccess, requestAllFilesAccess } from '@/services/permissions';
import {
  confirmDeleteOldInternalCopies,
  cleanupLeftoverParts,
  isMigrationPaused,
  pauseMigration,
  prepareMigration,
  startMigration,
  type MigrationPreflight,
  type MigrationProgress,
} from '@/services/storageMigration';
import {
  appendCleanupLog,
  getMigrationState,
  readCleanupLog,
  readMigrationLedger,
  readMigrationState,
  type CleanupLogEntry,
  type MigrationLedgerRead,
  type MigrationState,
  type MigrationStateRead,
} from '@/services/storageSettings';
import { summarizeCleanupEntry, type CleanupEntrySummary } from '@/domain/cleanupEntry';
import { describeTransferCounts } from '@/domain/transferCounts';
import { summarizeCleanupLog } from '@/domain/cleanupLog';
import { formatDateTimeArabic } from '@/domain/timestamp';
import { scanStorageBreakdown, type StorageBreakdown } from '@/services/storageUsage';
import { colors, fonts, fontSizes, radius, softShadow, spacing, tints } from '@/ui/theme';

/**
 * 8.3.0 — «نقل التخزين المشفّر للخارج».
 *
 * Hidden-only, and doubly gated: DecoyGuard bounces the whole route out of a
 * decoy session, and the system settings page is never opened from under a
 * facade (facadeCovering()). The permission state is re-read every time the app
 * comes back to the foreground, because the grant can only be given in Android
 * Settings — the user leaves the app to give it.
 *
 * Nothing here is automatic: the migration starts on a tap, can be paused
 * between files, and (in the default copy-all mode) never deletes an internal
 * original until a second explicit confirmation after playback testing.
 */

const KEEP_AWAKE_TAG = 'myreels-storage-migration';

function stateLabel(state: MigrationState | null): string {
  switch (state?.status ?? 'idle') {
    case 'running':
      return strings.externalStorageStateRunning;
    case 'paused':
      return strings.externalStorageStatePaused;
    case 'completed_copy_all':
      return strings.externalStorageStateCopyAll;
    case 'done':
      return strings.externalStorageStateDone;
    default:
      return strings.externalStorageStateIdle;
  }
}

function ExternalStorageBody(): React.JSX.Element {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUiStore((s) => s.showToast);
  useScreenCapturePolicy();

  const [granted, setGranted] = useState(hasAllFilesAccess);
  const [mode, setMode] = useState<MigrationMode>('copy-all');
  const [preflight, setPreflight] = useState<MigrationPreflight | null>(null);
  const [breakdown, setBreakdown] = useState<StorageBreakdown | null>(null);
  const [state, setState] = useState<MigrationState | null>(null);
  const [ledger, setLedger] = useState<MigrationLedgerRead | null>(null);
  const [migrationRead, setMigrationRead] = useState<MigrationStateRead | null>(null);
  const [cleanupLog, setCleanupLog] = useState<CleanupLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<MigrationProgress | null>(null);
  const runningRef = useRef(false);

  // 8.3.4 — every refresh gets a generation. A read that lands after a newer
  // refresh started is dropped instead of overwriting fresher data (a slow
  // pre-flight finishing after a migration used to put an older summary back
  // on screen), and each read is applied the moment it settles, so one slow or
  // hanging read cannot freeze the whole card.
  const refreshSeq = useRef(0);
  const refresh = useCallback(async (nextMode: MigrationMode) => {
    refreshSeq.current += 1;
    const generation = refreshSeq.current;
    const live = (): boolean => refreshSeq.current === generation;
    const settle = <T,>(
      work: Promise<T>,
      apply: (value: T) => void,
      fallback: () => void,
    ): void => {
      void work.then(
        (value) => {
          if (live()) {
            apply(value);
          }
        },
        () => {
          if (live()) {
            fallback();
          }
        },
      );
    };
    // A failing read must not blank the cleanup entry, and a failed pre-flight
    // must leave the candidate count UNKNOWN, not «nothing left inside».
    settle(prepareMigration({ mode: nextMode }), setPreflight, () => setPreflight(null));
    settle(scanStorageBreakdown(), setBreakdown, () => setBreakdown(null));
    settle(getMigrationState(), setState, () => setState(null));
    settle(readMigrationLedger(), setLedger, () =>
      setLedger({ status: 'unreadable', reason: 'db' }),
    );
    settle(readMigrationState(), setMigrationRead, () =>
      setMigrationRead({ status: 'unreadable', reason: 'db' }),
    );
    settle(readCleanupLog(), setCleanupLog, () => setCleanupLog([]));
  }, []);

  useEffect(() => {
    void refresh(mode);
  }, [mode, refresh]);

  // The grant is given OUTSIDE the app: re-read it on every return to active.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        return;
      }
      const now = hasAllFilesAccess();
      setGranted(now);
      void refresh(mode);
    });
    return () => sub.remove();
  }, [mode, refresh]);

  // Keep the screen awake only while the copy loop is actually running.
  useEffect(() => {
    if (!busy) {
      return undefined;
    }
    KeepAwake.activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      KeepAwake.deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [busy]);

  const openPermission = useCallback(() => {
    if (facadeCovering()) {
      return; // never a system screen from under a fake app
    }
    void requestAllFilesAccess().then((opened) => {
      if (opened) {
        showToast(strings.externalStoragePermOpened);
      }
    });
  }, [showToast]);

  const start = useCallback(() => {
    if (busy || runningRef.current || !preflight) {
      return;
    }
    if (!preflight.hasAccess) {
      showToast(strings.externalStorageNoAccess);
      return;
    }
    if (!preflight.enoughSpace) {
      showToast(missingSpaceMessage(preflight.requiredBytes, preflight.freeBytes));
      return;
    }
    runningRef.current = true;
    setBusy(true);
    setProgress(null);
    void startMigration({
      mode,
      onProgress: setProgress,
    })
      .then((result) => {
        if (!result.ok) {
          showToast(
            result.reason === 'no-access'
              ? strings.externalStorageNoAccess
              : result.reason === 'no-space'
                ? missingSpaceMessage(result.preflight.requiredBytes, result.preflight.freeBytes)
                : result.reason === 'folders'
                  ? strings.externalStorageFoldersFailed
                  : result.reason === 'busy'
                    ? strings.externalStorageBusyToast
                    : strings.externalStorageNoCandidates,
          );
          return;
        }
        const run = result.run;
        if (run.failedIds.length > 0) {
          showToast(strings.externalStorageFailedToast);
        } else if (run.status === 'paused') {
          showToast(strings.externalStoragePausedToast);
        } else {
          showToast(
            strings.externalStorageDoneToast
              .replace('%1', String(run.movedCount))
              .replace('%2', formatBytes(run.movedBytes)),
          );
        }
      })
      .finally(() => {
        runningRef.current = false;
        setBusy(false);
        void refresh(mode);
      });
  }, [busy, mode, preflight, refresh, showToast]);

  const pause = useCallback(() => {
    pauseMigration();
    showToast(strings.externalStoragePausedToast);
  }, [showToast]);

  const cleanParts = useCallback(() => {
    void cleanupLeftoverParts().then((result) => {
      showToast(
        result.deleted > 0
          ? strings.externalStorageCleanupDone
              .replace('%1', String(result.deleted))
              .replace('%2', formatBytes(result.bytes))
          : strings.externalStorageCleanupNone,
      );
      void refresh(mode);
    });
  }, [mode, refresh, showToast]);

  const running = state?.status === 'running';
  // 8.3.1 — a destination that cannot be prepared is a hard block, not a
  // toast after the tap: without this the button stayed enabled and the
  // user pressed it straight into «تعذّر تجهيز مجلد الوجهة».
  const startBlocked =
    busy || !preflight?.hasAccess || !preflight.enoughSpace || !preflight.foldersReady;

  // 8.3.4 — the user asked for the cleanup to be usable, with a mandatory
  // gate per row (the external copy exists and matches the recorded size, and
  // the row still points at it), an explicit confirmation, and a log of what
  // happened. Nothing runs without the tap.
  const runCleanup = useCallback(() => {
    if (!ledger || ledger.status !== 'ok' || ledger.entries.length === 0) {
      return;
    }
    if (busy || runningRef.current || isMigrationPaused()) {
      showToast(strings.externalStorageBusyToast);
      return;
    }
    // The confirmation and the run must agree on the SAME set: the snapshot the
    // user is looking at is handed to the service, which aborts if the ledger
    // changed meanwhile.
    const expected = {
      ids: ledger.entries.map((entry) => entry.videoId),
      bytes: ledger.entries.reduce((total, entry) => total + entry.bytes, 0),
    };
    const size = formatBytes(expected.bytes);
    appAlert(strings.cleanupConfirmTitle, strings.cleanupConfirmBody(expected.ids.length, size), [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.confirm,
        style: 'destructive',
        onPress: () => {
          runningRef.current = true;
          setBusy(true);
          void confirmDeleteOldInternalCopies({ expected })
            .then(async (result) => {
              if (result.outcome === 'busy') {
                showToast(strings.externalStorageBusyToast);
                return;
              }
              if (result.outcome === 'changed') {
                showToast(strings.cleanupChangedToast);
                return;
              }
              if (result.outcome === 'unreadable') {
                showToast(strings.cleanupUnreadableToast);
                return;
              }
              showToast(
                result.outcome === 'ledger-write-failed'
                  ? strings.cleanupLedgerWriteFailedToast
                  : result.deleted > 0
                    ? strings.cleanupDoneToast(result.deleted, formatBytes(result.bytes))
                    : strings.cleanupNothingDoneToast(result.skipped.length),
              );
              await appendCleanupLog({
                at: Date.now(),
                deleted: result.deleted,
                bytes: result.bytes,
                remaining: result.remaining,
                skipped: result.skipped,
              }).catch(() => undefined);
            })
            .catch(() => {
              showToast(strings.externalStorageFailedToast);
            })
            .finally(() => {
              runningRef.current = false;
              setBusy(false);
              void refresh(mode);
            });
        },
      },
    ]);
  }, [busy, ledger, mode, refresh, showToast]);

  // 8.3.4 — the cleanup entry is always rendered, and it only ever describes
  // what is recorded. A failed ledger read is never shown as «zero».
  const cleanupSummary: CleanupEntrySummary = useMemo(
    () =>
      summarizeCleanupEntry({
        ledger,
        migration: migrationRead,
        // Unknown, not zero: a failed pre-flight must not read as «nothing left».
        candidates: preflight?.candidatesKnown === false ? null : (preflight?.candidates.length ?? null),
        lastCleanup: cleanupLog[0] ? { at: cleanupLog[0].at, deleted: cleanupLog[0].deleted } : null,
      }),
    [ledger, migrationRead, preflight, cleanupLog],
  );

  // 8.3.4 — the stored counter is history, the live number is the census. They
  // are shown as what they are, and the gap between them is explained instead
  // of being left to look like six lost files.
  const counts = useMemo(
    () =>
      describeTransferCounts({
        // The counter comes from the honest read: an unreadable state shows no
        // history at all rather than the tolerant reader's neutral zero.
        movedCount: migrationRead?.status === 'ok' ? migrationRead.state.movedCount : null,
        movedBytes: migrationRead?.status === 'ok' ? migrationRead.state.movedBytes : 0,
        encryptedPrivate: preflight?.encryptedPrivateCount ?? null,
        candidates: preflight?.candidatesKnown === false ? null : (preflight?.candidates.length ?? null),
      }),
    [migrationRead, preflight],
  );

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
        <Text style={styles.title}>{strings.externalStorageTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.note}>{strings.externalStorageIntro}</Text>
          <Text style={styles.note}>{strings.externalStorageSettingsNote}</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.row}>
            <Icon
              name={granted ? 'checkmark-circle' : 'alert-circle'}
              size={22}
              color={granted ? colors.encrypted : colors.danger}
            />
            <Text style={styles.label}>
              {granted ? strings.externalStoragePermGranted : strings.externalStoragePermMissing}
            </Text>
          </View>
          {!granted ? (
            <Pressable onPress={openPermission} style={styles.secondaryBtn} accessibilityRole="button">
              <Text style={styles.secondaryText}>{strings.externalStoragePermButton}</Text>
            </Pressable>
          ) : null}
          {preflight?.externalBase ? (
            <Text style={styles.mono} numberOfLines={2}>
              {preflight.externalBase}
            </Text>
          ) : null}
        </View>

        {breakdown ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>{strings.externalStorageInternalTitle}</Text>
            <Text style={styles.total}>{formatBytes(breakdown.internalBytes)}</Text>
            {breakdown.internal
              .filter((item) => item.bytes > 0)
              .map((item) =>
                item.key === 'hold' ? (
                  // 8.3.5 — the hold folder is where the old originals pile up;
                  // the row that shows its size is the way in to clean them.
                  <Pressable
                    key={item.key}
                    style={styles.holdLink}
                    onPress={() => router.push('/held-files')}
                    accessibilityRole="button"
                    accessibilityLabel={strings.heldFilesRow}
                    testID="hold-files-link"
                  >
                    <View style={styles.usageRow}>
                      <Text style={styles.usageName}>{strings.heldFilesRow}</Text>
                      <Text style={styles.usageSize}>{formatBytes(item.bytes)}</Text>
                      <Icon name="chevron-back" size={18} color={colors.textSecondary} />
                    </View>
                    <Text style={styles.holdNote}>{strings.externalStorageHoldLinkNote}</Text>
                  </Pressable>
                ) : (
                  <View key={item.key} style={styles.usageRow}>
                    <Text style={styles.usageName}>{usageLabel(item.key)}</Text>
                    <Text style={styles.usageSize}>{formatBytes(item.bytes)}</Text>
                  </View>
                ),
              )}
            <Text style={styles.sectionLabel}>{strings.externalStorageExternalTitle}</Text>
            <Text style={styles.total}>{formatBytes(breakdown.externalBytes)}</Text>
            {!breakdown.externalReachable ? (
              <Text style={styles.warn}>{strings.externalStorageUnreachable}</Text>
            ) : null}
            {breakdown.external
              .filter((item) => item.bytes > 0)
              .map((item) => (
                <View key={item.key} style={styles.usageRow}>
                  <Text style={styles.usageName}>{usageLabel(item.key)}</Text>
                  <Text style={styles.usageSize}>{formatBytes(item.bytes)}</Text>
                </View>
              ))}
            <View style={styles.usageRow}>
              <Text style={styles.usageName}>{strings.externalStorageFreeLabel}</Text>
              <Text style={styles.usageSize}>
                {Number.isFinite(breakdown.externalFreeBytes)
                  ? formatBytes(breakdown.externalFreeBytes)
                  : '—'}
              </Text>
            </View>
          </View>
        ) : null}

        {preflight ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>{strings.externalStorageSkippedTitle}</Text>
            <Text style={styles.note}>
              {strings.externalStorageSkippedVideos.replace(
                '%1',
                String(preflight.skippedUnencryptedVideos),
              )}
            </Text>
            {preflight.skippedPlaintextVaultPhotos > 0 ? (
              <Text style={styles.note}>
                {strings.externalStorageSkippedPhotos.replace(
                  '%1',
                  String(preflight.skippedPlaintextVaultPhotos),
                )}
              </Text>
            ) : null}
            <Text style={styles.note}>{strings.externalStorageHoldNote}</Text>
            {preflight.trashBytes > 0 ? (
              <Text style={styles.note}>
                {strings.externalStorageTrashNote.replace('%1', formatBytes(preflight.trashBytes))}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>{strings.externalStorageModeTitle}</Text>
          <Pressable
            onPress={() => setMode('copy-all')}
            style={styles.option}
            accessibilityRole="radio"
            accessibilityState={{ selected: mode === 'copy-all' }}
          >
            <Icon
              name={mode === 'copy-all' ? 'radio-button-on' : 'radio-button-off'}
              size={22}
              color={mode === 'copy-all' ? colors.text : colors.textSecondary}
            />
            <Text style={styles.optionText}>{strings.externalStorageModeCopyAll}</Text>
          </Pressable>
          <Text style={styles.note}>{strings.externalStorageModeCopyAllHint}</Text>
          <Pressable
            onPress={() => setMode('per-file')}
            style={styles.option}
            accessibilityRole="radio"
            accessibilityState={{ selected: mode === 'per-file' }}
          >
            <Icon
              name={mode === 'per-file' ? 'radio-button-on' : 'radio-button-off'}
              size={22}
              color={mode === 'per-file' ? colors.text : colors.textSecondary}
            />
            <Text style={styles.optionText}>{strings.externalStorageModePerFile}</Text>
          </Pressable>
          <Text style={styles.note}>{strings.externalStorageModePerFileHint}</Text>
          {preflight && !preflight.enoughSpace ? (
            <Text style={styles.warn}>
              {missingSpaceMessage(preflight.requiredBytes, preflight.freeBytes)}
            </Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>{stateLabel(state)}</Text>
          {busy && progress ? (
            <Text style={styles.mono}>
              {strings.externalStorageProgress
                .replace('%1', String(progress.index + 1))
                .replace('%2', String(progress.total))
                .replace('%3', megabytes(progress.bytesPerSecond))}
            </Text>
          ) : null}
          {counts.moved > 0 ? (
            <>
              <Text style={styles.mono}>
                {strings.externalStorageLastMove(counts.moved, formatBytes(counts.movedBytes))}
              </Text>
              <Text style={styles.note}>{strings.externalStorageLastMoveNote}</Text>
            </>
          ) : null}
          {counts.outside == null ? (
            <Text style={styles.warn}>{strings.externalStorageLiveOutsideUnknown}</Text>
          ) : (
            <Text style={styles.note} testID="transfer-live-outside">
              {strings.externalStorageLiveOutside(counts.outside)}
            </Text>
          )}
          {counts.afterLastMove != null && counts.afterLastMove > 0 ? (
            <Text style={styles.note} testID="transfer-after-move">
              {strings.externalStorageEncryptedAfterMove(counts.afterLastMove)}
            </Text>
          ) : null}
          {counts.afterLastMove === 0 ? (
            <Text style={styles.note}>{strings.externalStorageCountsAgree}</Text>
          ) : null}
          {counts.movedExceedsLive ? (
            <Text style={styles.note}>
              {strings.externalStorageCountsHistory(counts.moved)}
            </Text>
          ) : null}
          <Text style={styles.note}>{strings.externalStorageEncryptionSetNote}</Text>
          {preflight && preflight.hasAccess && !preflight.foldersReady ? (
            <Text style={styles.warn}>{strings.externalStorageFoldersBlocked}</Text>
          ) : null}
          <View style={styles.btnRow}>
            {running || isMigrationPaused() ? (
              <Pressable
                onPress={busy ? pause : start}
                disabled={!busy && startBlocked}
                style={[styles.secondaryBtn, !busy && startBlocked && { opacity: 0.45 }]}
                accessibilityRole="button"
                accessibilityState={{ disabled: !busy && startBlocked }}
              >
                <Text style={styles.secondaryText}>
                  {busy ? strings.externalStoragePause : strings.externalStorageResume}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={start}
              disabled={startBlocked}
              style={[styles.primaryBtn, startBlocked && { opacity: 0.45 }]}
              accessibilityRole="button"
              accessibilityState={{ disabled: startBlocked }}
            >
              <Text style={styles.primaryText}>{strings.externalStorageStart}</Text>
            </Pressable>
          </View>
          <CleanupEntryCard
            summary={cleanupSummary}
            onRun={runCleanup}
            busy={busy}
            log={summarizeCleanupLog(cleanupLog[0] ?? null)}
          />
          <Pressable onPress={cleanParts} style={styles.secondaryBtn} accessibilityRole="button">
            <Text style={styles.secondaryText}>{strings.externalStorageCleanupParts}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

function usageLabel(key: string): string {
  switch (key) {
    case 'vaultVideos':
      return strings.usageVaultVideos;
    case 'privateVideos':
      return strings.usagePrivateVideos;
    case 'vaultPhotos':
      return strings.usageVaultPhotos;
    case 'hold':
      return strings.usageHold;
    case 'trash':
      return strings.usageTrash;
    case 'videoThumbs':
      return strings.usageVideoThumbs;
    case 'playCache':
      return strings.usagePlayCache;
    case 'vaultTmp':
      return strings.usageVaultTmp;
    case 'thumbCache':
      return strings.usageThumbCache;
    case 'vaultThumbCache':
      return strings.usageVaultThumbCache;
    case 'viewerCache':
      return strings.usageViewerCache;
    case 'mediaCaches':
      return strings.usageMediaCaches;
    case 'imageCaches':
      return strings.usageImageCaches;
    case 'shareCache':
      return strings.usageShareCache;
    case 'externalVault':
      return strings.usageExternalVault;
    case 'externalPrivate':
      return strings.usageExternalPrivate;
    case 'externalPhotos':
      return strings.usageExternalPhotos;
    default:
      return key;
  }
}

/**
 * 8.3.4 — «النسخ الداخلية القديمة»: a permanent entry that explains the state
 * of the internal originals a copy-all migration kept.
 *
 * The action is always rendered and only enabled when the ledger holds
 * recorded copies and no run is in flight. Every deletion is gated per row by
 * the service (domain/cleanupGate + the file checks), and the confirmation
 * says plainly that the copy's content is not verified. No video name and no
 * file path appears here — counts and sizes only.
 */
function CleanupEntryCard({
  summary,
  onRun,
  busy,
  log,
}: {
  summary: CleanupEntrySummary;
  onRun: () => void;
  busy: boolean;
  log: ReturnType<typeof summarizeCleanupLog>;
}): React.JSX.Element {
  const canRun = summary.actionEnabled && !busy;
  const skipLabel = (reason: string): string => {
    switch (reason) {
      case 'external-missing':
        return strings.cleanupSkipExternalMissing;
      case 'size-mismatch':
        return strings.cleanupSkipSizeMismatch;
      case 'row-moved':
        return strings.cleanupSkipRowMoved;
      case 'delete-failed':
        return strings.cleanupSkipDeleteFailed;
      case 'still-present':
        return strings.cleanupSkipStillPresent;
      case 'internal-missing':
        return strings.cleanupSkipInternalMissing;
      case 'unverifiable':
        return strings.cleanupSkipUnverifiable;
      case 'duplicate':
        return strings.cleanupSkipDuplicate;
      default:
        return strings.cleanupSkipUnknown;
    }
  };
  const headline = ((): string => {
    switch (summary.state) {
      case 'loading':
        return strings.cleanupEntryLoadingHeadline;
      case 'ledger':
        return strings.cleanupEntryLedgerHeadline(summary.entries, formatBytes(summary.bytes));
      case 'record-unreadable':
        return strings.cleanupEntryUnreadableHeadline;
      case 'state-unreadable':
        return strings.cleanupEntryStateUnreadableHeadline;
      case 'per-file':
        return strings.cleanupEntryPerFileHeadline;
      case 'copy-all-unrecorded':
        return strings.cleanupEntryUnrecordedHeadline;
      case 'run-unconfirmed':
        return strings.cleanupEntryRunUnconfirmedHeadline;
      case 'cleaned':
        return strings.cleanupEntryCleanedHeadline;
      default:
        return strings.cleanupEntryNoRecordHeadline;
    }
  })();

  const detail = ((): string => {
    switch (summary.state) {
      case 'loading':
        return strings.cleanupEntryLoadingDetail;
      case 'ledger':
        return strings.cleanupEntryLedgerDetail;
      case 'record-unreadable':
        return strings.cleanupEntryUnreadableDetail;
      case 'state-unreadable':
        return strings.cleanupEntryStateUnreadableDetail;
      case 'per-file':
        return strings.cleanupEntryPerFileDetail;
      case 'copy-all-unrecorded':
        return strings.cleanupEntryUnrecordedDetail;
      case 'run-unconfirmed':
        return strings.cleanupEntryRunUnconfirmedDetail;
      case 'cleaned':
        return strings.cleanupEntryCleanedDetail;
      default:
        return strings.cleanupEntryNoRecordDetail;
    }
  })();

  return (
    <View style={styles.card} testID="cleanup-entry">
      <Text style={styles.sectionLabel}>{strings.cleanupEntryTitle}</Text>
      <Text style={styles.note} testID="cleanup-entry-headline">
        {headline}
      </Text>
      <Text style={styles.note} testID="cleanup-entry-detail">
        {detail}
      </Text>
      {summary.candidates === null ? (
        <Text style={styles.warn}>{strings.cleanupEntryCandidatesUnknown}</Text>
      ) : summary.candidates > 0 ? (
        <Text style={styles.note}>{strings.cleanupEntryCandidates(summary.candidates)}</Text>
      ) : null}
      {summary.dropped > 0 ? (
        <Text style={styles.warn}>{strings.cleanupEntryDropped(summary.dropped)}</Text>
      ) : null}
      <Text style={summary.tone === 'warn' ? styles.warn : styles.note}>
        {strings.cleanupEntryRisk}
      </Text>
      <Text style={styles.note}>{strings.cleanupEntryRollback}</Text>
      <Pressable
        onPress={canRun ? onRun : undefined}
        disabled={!canRun}
        style={[styles.dangerBtn, !canRun && { opacity: 0.45 }]}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canRun }}
        accessibilityLabel={strings.cleanupRunButton}
        testID="cleanup-entry-action"
      >
        <Text style={styles.dangerText}>{strings.cleanupRunButton}</Text>
      </Pressable>
      {canRun ? null : (
        <Text style={styles.note} testID="cleanup-entry-locked">
          {strings.cleanupEntryActionLocked}
        </Text>
      )}
      {log ? (
        <View testID="cleanup-log">
          <Text style={styles.sectionLabel}>{strings.cleanupLogTitle}</Text>
          <Text style={styles.note} testID="cleanup-log-line">
            {strings.cleanupLogLine(formatDateTimeArabic(log.at), log.deleted, formatBytes(log.bytes))}
          </Text>
          {log.skippedCount > 0 ? (
            <Text style={styles.warn} testID="cleanup-log-skipped">
              {strings.cleanupLogSkippedLine(
                log.skippedCount,
                log.skipped.map((tally) => `${skipLabel(tally.reason)} (${tally.count})`).join(' · '),
              )}
            </Text>
          ) : null}
          {log.remaining > 0 ? (
            <Text style={styles.note}>{strings.cleanupLogRemaining(log.remaining)}</Text>
          ) : null}
        </View>
      ) : null}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { flex: 1, color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  sectionLabel: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: fontSizes.sm },
  total: {
    direction: 'ltr',
    textAlign: 'left',
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 24,
    fontVariant: ['tabular-nums'],
  },
  note: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  warn: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: fontSizes.sm },
  mono: {
    direction: 'ltr',
    textAlign: 'left',
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
  },
  usageRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 26 },
  holdLink: { gap: spacing.xs, paddingVertical: spacing.xs },
  holdNote: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  usageName: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  usageSize: {
    direction: 'ltr',
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    fontVariant: ['tabular-nums'],
  },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  optionText: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: fontSizes.md },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  primaryBtn: {
    flex: 1,
    backgroundColor: colors.text,
    borderRadius: radius.pill,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: colors.onInk, fontFamily: fonts.bold, fontSize: fontSizes.md },
  secondaryBtn: {
    flex: 1,
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  secondaryText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  dangerBtn: {
    backgroundColor: tints.red,
    borderRadius: radius.pill,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.md },
});

/** Hidden-only: a decoy session never sees this route at all. */
export default function ExternalStorageScreen() {
  return (
    <DecoyGuard>
      <ExternalStorageBody />
    </DecoyGuard>
  );
}

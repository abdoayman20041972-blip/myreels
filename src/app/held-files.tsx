import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appAlert } from '@/ui/appDialog';
import { useDecoyStore } from '@/state/decoyStore';
import { useUiStore } from '@/state/uiStore';
import {
  deleteHeldFile,
  inspectHeldFile,
  listHeldForReview,
  type HeldReviewEntry,
} from '@/services/originalHold';
import {
  needsStrongConfirm,
  summarizeHeld,
  summarizeHeldRun,
  type HeldKeepReason,
  type HeldProof,
  type HeldRunLog,
  type HeldState,
} from '@/domain/heldReview';
import { formatBytes } from '@/domain/spaceAnalyzer';
import { formatDateTimeArabic } from '@/domain/timestamp';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * 8.0.0 — «الملفات الأصلية المحفوظة»: the originals that encrypt/decrypt
 * parked. 8.3.5 — the user's decision is the authority: every file can be
 * deleted once he confirms, and the content proof (byte for byte against the
 * other copy) is shown as a warning, never used to disable the button. The
 * numbers summary, a step-by-step bulk run with visible progress, a stop
 * control and a short log of the last run live here.
 */
const STATE_TEXT: Record<HeldState, string> = {
  replaced: strings.heldStateReplaced,
  'no-video': strings.heldStateNoVideo,
  'in-trash': strings.heldStateInTrash,
  'only-copy': strings.heldStateOnlyCopy,
  'in-use': strings.heldStateInUse,
  unverifiable: strings.heldStateUnverifiable,
};

const PROOF_TEXT: Record<HeldProof, string> = {
  identical: strings.heldProofIdentical,
  differs: strings.heldProofDiffers,
  'no-other-copy': strings.heldProofNone,
  unverifiable: strings.heldProofUnknown,
};

/** Outside the component: the run log carries a timestamp, and a component
 *  body must stay pure for the render-time rules. */
function buildRunLog(
  deleted: number,
  bytes: number,
  kept: HeldKeepReason[],
  proofs: HeldProof[] = [],
): HeldRunLog {
  return summarizeHeldRun({ at: Date.now(), deleted, deletedBytes: bytes, kept, proofs });
}

const KEEP_TEXT: Record<HeldKeepReason, string> = {
  'kept-outside': strings.heldKeepOutside,
  decoy: strings.heldKeepDecoy,
  missing: strings.heldKeepMissing,
  error: strings.heldKeepError,
};

export default function HeldFilesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUiStore((s) => s.showToast);
  const [loaded, setItems] = useState<HeldReviewEntry[]>([]);
  const [busyUri, setBusyUri] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; bytes: number } | null>(
    null,
  );
  const [log, setLog] = useState<HeldRunLog | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const stopRef = useRef(false);
  // A decoy session never sees (or touches) the real private files.
  const decoy = useDecoyStore((st) => st.active); // reactive: a session switch re-renders at once

  const items = decoy ? [] : loaded;

  const load = useCallback(async () => {
    if (decoy) {
      setItems([]);
      setLoadFailed(false);
      return;
    }
    const result = await listHeldForReview();
    // 8.3.6 — the service answers `failed` instead of swallowing the error: a
    // failed read must never look like an empty folder.
    setItems(result.items);
    setLoadFailed(result.failed);
  }, [decoy]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const working = busyUri !== null || bulk;
  const summary = summarizeHeld(items);
  const eligible = items.filter((i) => i.state === 'replaced');
  const orphans = items.filter((i) => i.state === 'no-video');
  const blocked = items.filter((i) => i.state !== 'replaced' && i.state !== 'no-video');

  /** Deletes one file after a confirmation that carries the proof verdict. */
  const deleteOne = (item: HeldReviewEntry) => {
    void (async () => {
      setBusyUri(item.uri);
      const inspection = await inspectHeldFile(item.uri);
      setBusyUri(null);
      const proof = PROOF_TEXT[inspection.proof];
      // The stronger question is asked whenever the proof did NOT come back
      // «identical» — a file with no other copy included. It is a warning, not
      // a gate: the button works either way.
      const strong = needsStrongConfirm(item.state) || inspection.proof !== 'identical';
      // 8.3.6 — the confirmation names WHAT this file is, not only the proof:
      // in-use breaks the video at once, only-copy leaves no other copy, and
      // in-trash breaks restoring it from the trash. It still deletes.
      appAlert(
        strong ? strings.heldDeleteNoVideoTitle : strings.heldDeleteAnywayTitle,
        `${STATE_TEXT[item.state]}. ${strings.heldDeleteAnywayBody(formatBytes(item.sizeBytes), proof)}`,
        [
          { text: strings.cancel, style: 'cancel' },
          {
            text: strings.heldDelete,
            style: 'destructive',
            onPress: () => {
              void (async () => {
                setBusyUri(item.uri);
                const result = await deleteHeldFile(item.uri);
                setBusyUri(null);
                if (result.ok) {
                  setLog(buildRunLog(1, result.bytes, [], [result.proof]));
                  showToast(strings.heldDeletedToast(1, 0));
                } else {
                  showToast(strings.heldKeptToast);
                }
                await load();
              })();
            },
          },
        ],
      );
    })();
  };

  /** 8.3.6 — one run for the files with no library video: the biggest space. */
  const deleteAllOrphans = (): void => {
    appAlert(
      strings.heldDeleteAllOrphansTitle,
      strings.heldDeleteAllOrphansBody(orphans.length, formatBytes(summary.orphanBytes)),
      [
        { text: strings.cancel, style: 'cancel' },
        { text: strings.heldDelete, style: 'destructive', onPress: () => void runBulk(orphans) },
      ],
    );
  };

  const runBulk = async (targets: readonly HeldReviewEntry[]): Promise<void> => {
    stopRef.current = false;
    setBulk(true);
    setProgress({ done: 0, total: targets.length, bytes: 0 });
    const kept: HeldKeepReason[] = [];
    const proofs: HeldProof[] = [];
    let deleted = 0;
    let bytes = 0;
    let done = 0;
    for (const item of targets) {
      if (stopRef.current) {
        break;
      }
      setBusyUri(item.uri);
      const result = await deleteHeldFile(item.uri);
      setBusyUri(null);
      done += 1;
      if (result.ok) {
        deleted += 1;
        bytes += result.bytes;
        proofs.push(result.proof);
      } else if (result.reason === 'missing') {
        kept.push('missing');
      } else if (result.reason === 'error') {
        kept.push('error');
      } else if (result.reason === 'decoy') {
        kept.push('decoy');
        break;
      } else {
        kept.push('kept-outside');
      }
      setProgress({ done, total: targets.length, bytes });
      // Yield between files: the screen paints the progress and the app stays
      // responsive while a multi-gigabyte run walks file by file.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    setBulk(false);
    setProgress(null);
    setLog(buildRunLog(deleted, bytes, kept, proofs));
    showToast(strings.heldDeletedToast(deleted, kept.length));
    await load();
  };

  const deleteAllSafe = () => {
    appAlert(
      strings.heldDeleteAllTitle,
      strings.heldDeleteAllBody(eligible.length, formatBytes(summary.eligibleBytes)),
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.heldDelete,
          style: 'destructive',
          onPress: () => {
            void runBulk(eligible);
          },
        },
      ],
    );
  };

  const row = (item: HeldReviewEntry): React.JSX.Element => (
    <View key={item.uri} style={styles.row}>
      <Text style={styles.name} numberOfLines={1}>
        {item.videoName ?? item.filename}
      </Text>
      <Text style={styles.fileName} numberOfLines={2} testID={`held-file-name-${item.videoId}`}>
        {strings.heldRowFile(item.filename)}
      </Text>
      <Text style={styles.meta}>
        {formatBytes(item.sizeBytes)} · {formatDateTimeArabic(item.heldAt)}
      </Text>
      <Text style={styles.state}>{STATE_TEXT[item.state]}</Text>
      <Pressable
        style={[styles.deleteButton, working && styles.disabled]}
        disabled={working}
        onPress={() => deleteOne(item)}
        accessibilityLabel={strings.heldDelete}
      >
        {busyUri === item.uri ? <ActivityIndicator color={colors.danger} /> : null}
        <Text style={styles.deleteText}>
          {busyUri === item.uri ? strings.heldChecking : strings.heldDelete}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
          accessibilityLabel={strings.back}
        >
          <Icon name="chevron-forward" size={28} color={colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {strings.heldFilesTitle}
          </Text>
          <Text style={styles.subtitle}>
            {strings.heldFilesTotal(items.length, formatBytes(summary.totalBytes))}
          </Text>
        </View>
        <Icon name="archive-outline" size={22} color={colors.textSecondary} />
      </View>
      <Text style={styles.intro}>{strings.heldFilesIntro}</Text>
      {loadFailed ? (
        <View style={styles.emptyWrap}>
          <Icon name="alert-circle-outline" size={48} color={colors.danger} />
          <Text style={styles.emptyText} testID="held-load-failed">
            {strings.heldLoadFailed}
          </Text>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name="checkmark-circle-outline" size={48} color={colors.textSecondary} />
          <Text style={styles.emptyText}>{strings.heldFilesEmpty}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.listWrap}>
          <View style={styles.summary}>
            <Text style={styles.sectionLabel}>{strings.heldSummaryTitle}</Text>
            <Text style={styles.summaryLine} testID="held-summary-eligible">
              {strings.heldSummaryEligible(summary.eligible, formatBytes(summary.eligibleBytes))}
            </Text>
            <Text style={styles.summaryLine} testID="held-summary-orphan">
              {strings.heldSummaryOrphan(summary.orphan, formatBytes(summary.orphanBytes))}
            </Text>
            {summary.blocked > 0 ? (
              <Text style={styles.summaryLine} testID="held-summary-blocked">
                {strings.heldSummaryBlocked(summary.blocked, formatBytes(summary.blockedBytes))}
              </Text>
            ) : null}
          </View>

          {eligible.length > 0 ? (
            <Pressable
              style={[styles.bulkButton, working && styles.disabled]}
              disabled={working}
              onPress={deleteAllSafe}
              accessibilityLabel={strings.heldDeleteAllSafe(eligible.length)}
            >
              {bulk ? <ActivityIndicator color={colors.danger} /> : null}
              <Text style={styles.bulkText}>
                {bulk ? strings.heldChecking : strings.heldDeleteAllSafe(eligible.length)}
              </Text>
            </Pressable>
          ) : null}

          {orphans.length > 0 ? (
            <Pressable
              style={[styles.bulkButton, working && styles.disabled]}
              disabled={working}
              onPress={deleteAllOrphans}
              accessibilityLabel={strings.heldDeleteAllOrphans(orphans.length)}
            >
              {bulk ? <ActivityIndicator color={colors.danger} /> : null}
              <Text style={styles.bulkText}>
                {bulk ? strings.heldChecking : strings.heldDeleteAllOrphans(orphans.length)}
              </Text>
            </Pressable>
          ) : null}

          {progress ? (
            <View style={styles.progressRow}>
              <Text style={styles.progressText} testID="held-progress">
                {strings.heldBulkProgress(
                  progress.done,
                  progress.total,
                  formatBytes(progress.bytes),
                )}
              </Text>
              <Pressable
                onPress={() => {
                  stopRef.current = true;
                }}
                accessibilityLabel={strings.heldBulkStop}
              >
                <Text style={styles.stopText}>{strings.heldBulkStop}</Text>
              </Pressable>
            </View>
          ) : null}

          {log ? (
            <View style={styles.logCard} testID="held-log">
              <Text style={styles.sectionLabel}>{strings.heldLogTitle}</Text>
              <Text style={styles.summaryLine} testID="held-log-line">
                {strings.heldLogLine(log.deleted, formatBytes(log.bytes))}
              </Text>
              {log.deleted > 0 ? (
                <Text style={styles.summaryLine} testID="held-log-proofs">
                  {strings.heldLogProofs(
                    log.proofs.identical,
                    log.proofs.differs,
                    log.proofs.none,
                    log.proofs.unknown,
                  )}
                </Text>
              ) : null}
              {log.kept.map((entry) => (
                <Text key={entry.reason} style={styles.summaryLine}>
                  {strings.heldLogKept(KEEP_TEXT[entry.reason], entry.count)}
                </Text>
              ))}
            </View>
          ) : null}

          {eligible.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{strings.heldSectionEligible}</Text>
              {eligible.map(row)}
            </View>
          ) : null}

          {orphans.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{strings.heldSectionOrphan}</Text>
              <Text style={styles.sectionNote}>{strings.heldSectionOrphanNote}</Text>
              {orphans.map(row)}
            </View>
          ) : null}

          {blocked.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{strings.heldSectionBlocked}</Text>
              {blocked.map(row)}
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  backButton: {
    width: hitTarget,
    height: hitTarget,
    marginStart: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: { flex: 1 },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    includeFontPadding: false,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  intro: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
    textAlign: 'auto',
    writingDirection: 'rtl',
    lineHeight: fontSizes.sm * 1.5,
  },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  emptyText: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.md },
  listWrap: { padding: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.sm },
  summary: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  summaryLine: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'auto',
    writingDirection: 'rtl',
  },
  section: { gap: spacing.sm, marginTop: spacing.sm },
  sectionLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
    textAlign: 'auto',
    writingDirection: 'rtl',
  },
  sectionNote: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'auto',
    writingDirection: 'rtl',
    lineHeight: fontSizes.sm * 1.5,
  },
  logCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  progressText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'auto',
    writingDirection: 'rtl',
  },
  stopText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.sm },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    textAlign: 'auto',
    writingDirection: 'rtl',
  },
  fileName: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    writingDirection: 'ltr',
    textAlign: 'left',
  },
  meta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    direction: 'ltr',
  },
  state: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'auto',
    writingDirection: 'rtl',
    lineHeight: fontSizes.sm * 1.5,
  },
  deleteButton: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    alignItems: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginTop: spacing.xs,
  },
  deleteText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.sm },
  bulkButton: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.danger,
    padding: spacing.md,
  },
  bulkText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.md },
  disabled: { opacity: 0.5 },
});

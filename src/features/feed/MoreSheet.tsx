import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { hapticSuccess } from '@/ui/haptics';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { brandViolet, colors, fonts, fontSizes, hitTarget, radius, spacing, tints } from '@/ui/theme';
import { formatClock } from '@/domain/seekGestures';
import { videoDisplayDate } from '@/domain/timestamp';
import type { VideoRow } from '@/data/types';
import { appAlert } from '@/ui/appDialog';
import { useUiStore } from '@/state/uiStore';
import { useLeakStore } from '@/state/leakStore';
import { useDecoyStore } from '@/state/decoyStore';
import { formatBytes } from '@/domain/spaceAnalyzer';
import { encryptedSizeFor } from '@/domain/videoCrypto';
import { decryptVideoRow, encryptVideoRow } from '@/services/videoEncryption';

/**
 * More sheet: Mark as unseen, Speed shortcut, Video info, (v2.1) move
 * to / return from the hidden folder, (v2.2) delete the file from
 * the device, (v2.4) "save to gallery" for app-private downloads and
 * (v2.6) "خاص بالتطبيق" — mark a gallery video app-only: the file moves
 * into the app sandbox (invisible to every other app) while the video
 * stays in its folder and keeps playing in the reels.
 */
type MoreSheetProps = {
  visible: boolean;
  video: VideoRow | null;
  folderName: string | null;
  onMarkUnseen: () => void;
  onSpeed: () => void;
  /** v2.1: toggle the hidden-folder flag for this video. */
  onToggleHidden: () => void;
  /** v6.5: open the add-to-folder picker (user folders only). */
  onAddToFolder: () => void;
  /** v2.6: mark this video "خاص بالتطبيق" (app-only storage + badge). */
  onMakeAppOnly: () => void;
  /** v2.2: delete this video's FILE from the device (confirm lives upstream). */
  onDelete: () => void;
  /** v2.4: move a private download back into the phone gallery. */
  onExportToGallery: () => void;
  /** v6.1: set the in-app display name (null clears the override). */
  onRename: (name: string | null) => void;
  onClose: () => void;
};

export function MoreSheet({
  visible,
  video,
  folderName,
  onMarkUnseen,
  onSpeed,
  onToggleHidden,
  onAddToFolder,
  onMakeAppOnly,
  onDelete,
  onExportToGallery,
  onRename,
  onClose,
}: MoreSheetProps): React.JSX.Element {
  const accent = useAccent();
  // Decoy session: the hidden-folder and app-only rows must not EXIST (they
  // would reveal the app's private-storage features to a shoulder-surfer).
  const decoyActive = useDecoyStore((s) => s.active);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [job, setJob] = useState<{ progress: number } | null>(null);
  const cancelRef = useRef(false);

  // Prompt 7 — manual encrypt / decrypt with a confirm dialog (size + temp
  // space + the open-delay warning), a progress bar and a safe cancel.
  const runManual = (encrypt: boolean): void => {
    if (!video || job) {
      return;
    }
    const size = video.size_bytes ?? 0;
    const sizeLabel = size > 0 ? formatBytes(size) : '—';
    const tempLabel = size > 0 ? formatBytes(encrypt ? encryptedSizeFor(size) : size) : '—';
    const id = video.id;
    appAlert(
      encrypt ? strings.manualEncryptTitle : strings.manualDecryptTitle,
      (encrypt ? strings.manualConfirmBody : strings.manualDecryptBody)
        .replace('%1', sizeLabel)
        .replace('%2', tempLabel),
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: encrypt ? strings.manualEncrypt : strings.manualDecrypt,
          onPress: () => {
            cancelRef.current = false;
            setJob({ progress: 0 });
            const run = encrypt ? encryptVideoRow : decryptVideoRow;
            void run(id, {
              shouldCancel: () => cancelRef.current,
              onProgress: (d, t) => setJob({ progress: t > 0 ? d / t : 0 }),
            })
              .then((outcome) => {
                const toast = useUiStore.getState().showToast;
                toast(
                  outcome === 'ok'
                    ? strings.manualDoneToast
                    : outcome === 'cancelled'
                      ? strings.manualCancelledToast
                      : outcome === 'no-space'
                        ? strings.encryptionNoSpaceToast
                        : strings.manualFailedToast,
                );
              })
              .finally(() => setJob(null));
          },
        },
      ],
    );
  };

  // v6.1 — the rename row: seeded with the CURRENT display name, focused
  // automatically, submitted with the keyboard's done / the check button.
  // 8.0.0 — seed ONLY when the sheet opens or a different video is shown. The
  // playing video's row is rewritten every ~5s (watch-time save), which gives
  // `video` a new identity; depending on it closed the rename field and wiped
  // the draft mid-typing.
  const videoRef = useRef(video);
  useEffect(() => {
    videoRef.current = video;
  });
  const videoId = video?.id;
  useEffect(() => {
    const current = videoRef.current;
    if (visible && current) {
      setRenaming(false);
      setDraft(current.custom_name ?? current.filename);
    }
  }, [visible, videoId]);

  const submitRename = (): void => {
    const clean = draft.trim();
    // Deep-audit P1-4 — typing the file's OWN name (like clearing the field)
    // means «back to the file's name»: CLEAR the override instead of refusing
    // the save. The old `clean !== filename` guard silently dropped the edit,
    // leaving the stale custom name in place even though the displayed name
    // never changed.
    const next = clean.length === 0 || clean === (video?.filename ?? '') ? null : clean;
    if (video && next !== (video.custom_name ?? null)) {
      onRename(next);
      hapticSuccess();
    }
    setRenaming(false);
  };

  // 8.2.0 — is THIS video's gallery original still exposed? (An app-only move
  // whose system delete left the original behind registers it in the leak
  // registry.) Read straight from the store: the row below is the one place
  // he can act on it for a single video.
  const leakedOriginal = useLeakStore((s) =>
    video ? (s.leaks.find((l) => l.videoId === video.id) ?? null) : null,
  );

  const runLeakedOriginal = (): void => {
    if (!leakedOriginal) {
      return;
    }
    const entry = leakedOriginal;
    // Close first: the gallery app takes over the screen, and a sheet left
    // open behind it would come back on top of the video he just handled.
    onClose();
    void useLeakStore
      .getState()
      .openOriginal(entry)
      .then((outcome) => {
        const toast = useUiStore.getState().showToast;
        if (outcome === 'opened') {
          toast(strings.leakOriginalOpenedToast);
        } else if (outcome === 'deleted') {
          toast(strings.leakOriginalDeletedToast);
        } else if (outcome === 'gone') {
          toast(strings.leakOriginalGoneToast);
        } else if (outcome === 'denied') {
          toast(strings.leakFixDeniedToast);
        } else if (outcome === 'no-permission') {
          toast(strings.bulkNoPermissionToast);
        } else {
          toast(strings.deleteFailedToast);
        }
      })
      .catch(() => {
        useUiStore.getState().showToast(strings.deleteFailedToast);
      });
  };

  const isHidden = video?.is_hidden === 1;
  const isAppOnly = video?.storage === 'private' && video.is_hidden === 0 && video.is_private === 1;
  const isPrivateDownload = video?.storage === 'private' && video.is_hidden === 0;
  // Only a real gallery asset can become app-only — downloads and app-only
  // videos already live inside the sandbox.
  const canMakeAppOnly = video?.storage === 'gallery';
  return (
    <Sheet visible={visible} onClose={onClose} scroll keyboardLift>
      <SheetHandle />
      <Text style={styles.title}>{strings.more}</Text>
      <Pressable
        style={styles.option}
        onPress={() => {
          onMarkUnseen();
          onClose();
        }}
        accessibilityRole="button"
        accessibilityLabel={strings.markUnseen}
      >
        <Icon name="refresh" size={22} />
        <Text style={styles.optionText}>{strings.markUnseen}</Text>
      </Pressable>
      {/* v6.1 — in-app rename (display name only; the file is untouched). */}
      {renaming && video ? (
        <View style={styles.renameBox}>
          <TextInput
            ref={inputRef}
            style={styles.renameInput}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={submitRename}
            selectTextOnFocus
            maxLength={120}
            returnKeyType="done"
            // Deep-audit P1-4 — the row promises a focused field (the code
            // comment always said so): without this the user paid an extra
            // tap to raise the keyboard.
            autoFocus
            accessibilityLabel={strings.renameVideo}
          />
          <Pressable
            style={[styles.renameConfirm, { backgroundColor: accent }]}
            onPress={submitRename}
            accessibilityRole="button"
            accessibilityLabel={strings.confirm}
          >
            <Icon name="checkmark" size={20} color={colors.text} />
          </Pressable>
          <Pressable
            style={[styles.renameCancel, { borderColor: colors.border }]}
            onPress={() => setRenaming(false)}
            accessibilityRole="button"
            accessibilityLabel={strings.cancel}
          >
            <Icon name="close" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          style={styles.option}
          onPress={() => {
            setRenaming(true);
            setDraft(video?.custom_name ?? video?.filename ?? '');
          }}
          accessibilityRole="button"
          accessibilityLabel={strings.renameVideo}
        >
          <Icon name="create-outline" size={22} />
          <Text style={styles.optionText}>{strings.renameVideo}</Text>
        </Pressable>
      )}
      {decoyActive ? null : (
        <Pressable
          style={styles.option}
          onPress={() => {
            onToggleHidden();
            onClose();
          }}
          accessibilityRole="button"
          accessibilityLabel={isHidden ? strings.unhide : strings.moveToHidden}
        >
          <Icon name={isHidden ? 'lock-open-outline' : 'lock-closed-outline'} size={22} />
          <Text style={styles.optionText}>{isHidden ? strings.unhide : strings.moveToHidden}</Text>
        </Pressable>
      )}
      {/* v6.5 — «إضافة إلى مجلد»: sits next to hide/delete, lists ONLY the
          folders the user created (+ a create-new row). */}
      <Pressable
        style={styles.option}
        onPress={() => {
          onAddToFolder();
        }}
        accessibilityRole="button"
        accessibilityLabel={strings.addToFolder}
      >
        <Icon name="folder-open-outline" size={22} />
        <Text style={styles.optionText}>{strings.addToFolder}</Text>
      </Pressable>
      {canMakeAppOnly && !decoyActive ? (
        <Pressable
          style={styles.option}
          onPress={() => {
            onMakeAppOnly();
            onClose();
          }}
          accessibilityRole="button"
          accessibilityLabel={strings.makeAppOnly}
        >
          <Icon name="shield-checkmark-outline" size={22} />
          <Text style={styles.optionText}>{strings.makeAppOnly}</Text>
        </Pressable>
      ) : null}
      {job ? (
        <View style={styles.option}>
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text style={styles.optionText}>
              {strings.manualProgress} {Math.round(job.progress * 100)}%
            </Text>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface }}>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  width: `${Math.round(job.progress * 100)}%`,
                  backgroundColor: colors.encrypted,
                }}
              />
            </View>
          </View>
          <Pressable
            onPress={() => {
              cancelRef.current = true;
            }}
            accessibilityRole="button"
          >
            <Text style={styles.optionText}>{strings.manualCancel}</Text>
          </Pressable>
        </View>
      ) : isAppOnly ? (
        <Pressable
          style={styles.option}
          onPress={() => runManual(video?.is_encrypted !== 1)}
          accessibilityRole="button"
        >
          <Icon name="lock-closed-outline" size={22} />
          <Text style={styles.optionText}>
            {video?.is_encrypted === 1 ? strings.manualDecrypt : strings.manualEncrypt}
          </Text>
        </Pressable>
      ) : null}
      {isPrivateDownload ? (
        <Pressable
          style={styles.option}
          onPress={() => {
            onExportToGallery();
            onClose();
          }}
          accessibilityRole="button"
          accessibilityLabel={isAppOnly ? strings.backToLibrary : strings.saveToGallery}
        >
          <Icon name="save-outline" size={22} />
          <Text style={styles.optionText}>
            {isAppOnly ? strings.backToLibrary : strings.saveToGallery}
          </Text>
        </Pressable>
      ) : null}
      {/* 8.2.0 — the surviving gallery original of an app-only video. The
          action opens the ORIGINAL in the gallery app so he deletes it
          himself; the app's own verified delete is only the fallback when no
          app will take that asset. A decoy session never sees it. */}
      {leakedOriginal && !decoyActive && video ? (
        <Pressable
          style={styles.option}
          onPress={runLeakedOriginal}
          accessibilityRole="button"
          accessibilityLabel={strings.leakOriginalA11y}
        >
          <Icon name="alert-circle-outline" size={22} color={tints.amber} />
          <View style={styles.optionBody}>
            <Text style={styles.optionText}>{strings.leakOriginalRow}</Text>
            <Text style={styles.optionSub} numberOfLines={2}>
              {strings.leakOriginalRowHint.replace('%1', video.custom_name ?? video.filename)}
            </Text>
          </View>
        </Pressable>
      ) : null}
      {/* v6.6 — DESTRUCTIVE ZONE: a divider fences «حذف من الجهاز» off from
          the safe actions above, and the row itself wears the warning red
          (icon + label) so a slip of the thumb can't mistake it for a plain
          option — the same danger red the selection bar uses for deletes. */}
      <View style={styles.menuDivider} />
      <Pressable
        style={styles.option}
        onPress={() => {
          // v5.6 — close the sheet FIRST: the confirm dialog outlives the
          // Modal, and a sheet left open behind it used to keep showing a
          // video that the delete then removed from the queue.
          onClose();
          onDelete();
        }}
        accessibilityRole="button"
        accessibilityLabel={strings.a11yDeleteButton}
      >
        <Icon name="trash-outline" size={22} color={colors.danger} />
        <Text style={[styles.optionText, styles.optionTextDanger]}>{strings.deleteFromDevice}</Text>
      </Pressable>
      <Pressable
        style={styles.option}
        onPress={() => {
          onSpeed();
        }}
        accessibilityRole="button"
        accessibilityLabel={strings.speed}
      >
        <Icon name="speedometer" size={22} />
        <Text style={styles.optionText}>{strings.speed}</Text>
      </Pressable>
      {video ? (
        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>{strings.videoInfo}</Text>
          <InfoRow label={strings.infoFilename} value={video.custom_name ?? video.filename} />
          <InfoRow label={strings.infoFolder} value={folderName ?? '-'} />
          <InfoRow label={strings.infoDuration} value={formatClock(video.duration_ms)} />
          <InfoRow
            label={strings.infoResolution}
            value={video.width && video.height ? `${video.width} × ${video.height}` : '-'}
            ltr
          />
          {/* v6.5.2 — normalized epoch + fixed "2026/11/17" format: the raw
              value used to hit `new Date()` as seconds-or-double-ms and render
              a corrupted far-future year.
              v6.10.x (V-02) — the fallback chain: downloaded/private rows with
              `file_created_at = 0` used to render a lone "-" while the row
              still carried a sane modified/added date. */}
          <InfoRow label={strings.infoDate} value={videoDisplayDate(video)} ltr />
        </View>
      ) : null}
    </Sheet>
  );
}

function InfoRow({
  label,
  value,
  ltr = false,
}: {
  label: string;
  value: string;
  /** v6.10.x (V-02) — digits/slashes/× must keep their LEFT-to-right order
   *  under the RTL locale, or "2026/11/17" renders mirrored. */
  ltr?: boolean;
}): React.JSX.Element {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, ltr && styles.infoValueLtr]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitTarget,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  optionText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  /** 8.2.0 — the leak row's two-line body (title + the original's name). */
  optionBody: {
    flex: 1,
    gap: 2,
  },
  optionSub: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  /** v6.6 — the destructive delete row. */
  optionTextDanger: {
    color: colors.danger,
  },
  /** v6.6 — the divider that separates the destructive zone. */
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderStrong,
    marginHorizontal: spacing.lg,
    marginVertical: 6,
  },
  infoCard: {
    margin: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  infoTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    marginBottom: spacing.xs,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  infoLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  infoValue: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    flexShrink: 1,
  },
  /** v6.10.x (V-02) — pinned LTR for numeric values (dates, resolutions). */
  infoValueLtr: {
    direction: 'ltr',
  },
  /** v6.1 — the inline rename row. */
  renameBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  renameInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    // v6.7 — the rename field's focus ring follows the brand violet.
    borderColor: withAlpha(brandViolet, 0.4),
    paddingHorizontal: spacing.md,
    minHeight: 46,
    // v6.8.2 — explicit centering + RTL under every family's metrics.
    textAlignVertical: 'center',
    includeFontPadding: false,
    writingDirection: 'rtl',
  },
  renameConfirm: {
    width: 46,
    height: 46,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renameCancel: {
    width: 46,
    height: 46,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

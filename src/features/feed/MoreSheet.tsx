import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import type { VideoRow } from '@/data/types';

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
  /** v2.6: mark this video "خاص بالتطبيق" (app-only storage + badge). */
  onMakeAppOnly: () => void;
  /** v2.2: delete this video's FILE from the device (confirm lives upstream). */
  onDelete: () => void;
  /** v2.4: move a private download back into the phone gallery. */
  onExportToGallery: () => void;
  onClose: () => void;
};

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function MoreSheet({
  visible,
  video,
  folderName,
  onMarkUnseen,
  onSpeed,
  onToggleHidden,
  onMakeAppOnly,
  onDelete,
  onExportToGallery,
  onClose,
}: MoreSheetProps): React.JSX.Element {
  const isHidden = video?.is_hidden === 1;
  const isAppOnly =
    video?.storage === 'private' && video.is_hidden === 0 && video.is_private === 1;
  const isPrivateDownload = video?.storage === 'private' && video.is_hidden === 0;
  // Only a real gallery asset can become app-only — downloads and app-only
  // videos already live inside the sandbox.
  const canMakeAppOnly = video?.storage === 'gallery';
  return (
    <Sheet visible={visible} onClose={onClose}>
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
      {canMakeAppOnly ? (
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
        <Icon name="trash-outline" size={22} />
        <Text style={styles.optionText}>{strings.deleteFromDevice}</Text>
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
          <InfoRow label={strings.infoFilename} value={video.filename} />
          <InfoRow label={strings.infoFolder} value={folderName ?? '-'} />
          <InfoRow label={strings.infoDuration} value={formatDuration(video.duration_ms)} />
          <InfoRow
            label={strings.infoResolution}
            value={video.width && video.height ? `${video.width} × ${video.height}` : '-'}
          />
          <InfoRow
            label={strings.infoDate}
            value={new Date(video.file_created_at).toLocaleString('ar')}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

function InfoRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>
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
});
